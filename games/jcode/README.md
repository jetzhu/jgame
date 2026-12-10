# jcode

Adaptive Python practice for kids (grades 5–8): https://jgame.duckdns.org/jcode/

Kids solve short Python challenges in the browser. Their mistakes are mapped to the skills behind them, each skill moves
through *Not started → Attempted → Familiar → Proficient → Mastered*, and the next challenge is picked to close the most
important gap at the right difficulty. Coaching gives hints rather than answers, and an optional AI tutor (Claude by
default, or any other cloud or local model) can help as well. English and 简体中文.

**Status: skeleton (milestone M0).** It serves a landing page with a language switch and a browser capability check.
There is no Python runner, accounts or content yet.

## Layout

```
server.js            entry: node:http on 127.0.0.1:3102 (PORT), static public/, /healthz, /api/*
src/server/app.js    request handling + cross-origin isolation headers (COOP/COEP/CORP)
src/client/          Preact UI (main.jsx), i18n.js + locales/{en,zh}.json, index.html template, style.css
build.mjs            esbuild bundle → public/ (fully generated, git-ignored), ?v=<hash> cache-busters
test/                node --test: server over HTTP, i18n key parity
```

Planned (see the milestones below): `src/worker/` (Pyodide runner + Python test harness), `src/engine/` (pure mastery
model, mistake classifier and recommender, shared by client and server), `src/server/ai/` (provider adapters +
guardrails), `content/` (curriculum, challenges and lessons as YAML in both languages).

## Development

```
npm install
npm run build              # bundles into public/
npm test                   # starts the server on a random port and exercises it
PORT=3202 node server.js   # http://127.0.0.1:3202/
```

## Notes

- **Cross-origin isolation.** Pyodide needs `SharedArrayBuffer` for the Stop button, time limits and `input()`, which
  requires `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. `src/server/app.js`
  sets them on every response, so the Caddy route stays a plain `reverse_proxy`. Every asset must be same-origin
  (self-hosted, no CDNs).
- **All URLs in the client are relative**, because the app lives under `/jcode/` in production and at `/` locally.
- **Logins and data (from M3).** jcode is the one jgame app with accounts (families, parent login, child PIN). Learner
  data goes in a SQLite file outside the release tree (`~/srv/jcode-data`), and secrets go in `~/.config/jcode/env`
  (loaded by the unit if present). Neither is ever in this repo.
- **CI never needs an AI key.** AI tests use a mock provider.

## Milestones

M0 skeleton + deploy · M1 Pyodide runner (run/stop/timeout/input) + content self-test · M2 content pipeline + first
units (types, functions) · M3 accounts, attempts, mastery, recommender · M4 AI tutor · M5 placement, parent dashboard,
remaining MVP units.
