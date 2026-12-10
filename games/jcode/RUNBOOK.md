# jcode runbook

Day-to-day tasks on the server that hosts https://jgame.duckdns.org/jcode/. Everything runs as the normal user (no
sudo). Paths:

| What | Where |
|---|---|
| Live code (the current release) | `~/srv/jgame/current/games/jcode` |
| Database and backups | `~/srv/jcode-data/jcode.db`, `~/srv/jcode-data/backups/` |
| Secrets (AI keys), optional | `~/.config/jcode/env` |
| Service | `jcode.service` (systemd user unit, port 3102) |

Admin commands need the data folder set. Run them from the live code folder:

```sh
cd ~/srv/jgame/current/games/jcode
export JCODE_DATA=~/srv/jcode-data
```

## Accounts

Accounts are invite-only. Each command prints a one-time link. Send it privately: whoever opens it first uses it. The
person who opens the link chooses their own password, so nobody else ever sees it.

| Task | Command | Link valid for |
|---|---|---|
| First admin account (new install) | `node scripts/admin.mjs setup` | 24 hours |
| A new family (another parent) | `node scripts/admin.mjs invite` | 3 days |
| A parent forgot their password | `node scripts/admin.mjs reset <username>` | 24 hours |
| List families and accounts | `node scripts/admin.mjs list` | |

- **The admin can also create family invites in the app:** sign in, open **Family**, then **Invite another family**.
- **A child forgot their PIN:** the parent opens **Family**, picks the child, clicks **Edit** and types a new PIN. That
  also ends the child's lockout and signs them out everywhere.
- **Lockouts:**
  - 5 wrong PINs locks that child's sign-in for 10 minutes.
  - 8 wrong passwords locks a parent account for 15 minutes.
  - 30 sign-in tries from one address in 10 minutes blocks that address for a while.
  - Lockouts are kept in memory, so restarting the service clears them.
- **Kid sign-in on a new computer:** a parent signs in on that computer, turns on **Kids can sign in on this
  computer** on the Family page, then signs out.
- **Starting levels:** on the child's **Edit** form, set **Khan Academy unit** to the unit they are on now; earlier
  units start as *Familiar*. Kids are also offered the **warm-up quests** on their home page until they have done
  them (or tried 15 challenges); a kid can always open them again at `#/warmup`. Neither ever lowers a skill they
  have practiced.
- **Weekly summary:** at the top of each child's page under **Family**, for this week or earlier ones (‹ ›). Weeks
  run Monday to Sunday in the server's time zone. **Write a summary with AI** costs one AI call from the monthly
  budget (free on a local model); it is saved per week and language, at most 6 per child a week. Nothing is emailed.

## Health and logs

```sh
curl -s https://jgame.duckdns.org/jcode/api/health      # {"ok":true,...,"db":true}
systemctl --user status jcode
journalctl --user -u jcode -n 100 --no-pager            # app log
journalctl --user -u jgame-deploy -n 50 --no-pager      # deploys ("[deploy] live: <commit>")
systemctl --user restart jcode
```

## Deploys

A push to `main` of the jgame repo deploys within about a minute:
1. `jgame-deploy.timer` runs `deploy/deploy.sh`.
2. The script runs every check and installs the new release.
3. It restarts the services and checks their health.
4. If any check fails, it rolls back on its own.

The database is outside the release folders, so deploys and rollbacks never touch it.

## Backups and restore

The service takes one snapshot a day, at startup and then every 6 hours if the day has none yet. It keeps the newest 14,
named `~/srv/jcode-data/backups/jcode-YYYY-MM-DD.db`. For a copy somewhere else, copy that folder.

To restore a snapshot:

```sh
systemctl --user stop jcode
cd ~/srv/jcode-data
mkdir -p broken && mv jcode.db jcode.db-wal jcode.db-shm broken/ 2>/dev/null
cp backups/jcode-YYYY-MM-DD.db jcode.db
systemctl --user start jcode
```

Attempts made after the snapshot are lost. Skill levels are recomputed from the restored attempts automatically.

## AI tutor (Coach)

Coach answers kids' questions with an AI model. If no model is set up, or a limit is reached, kids get the written hints
instead, so the site works without it.

**Turn on Claude (the default):**

1. Get an API key from the Claude Console (console.anthropic.com, under API keys).
2. Sign in as the admin, open **Family → AI tutor settings**, paste the key into **API key** under Primary AI, and click
   **Test connection**, then **Save**.
   - The key is saved on the server in `~/srv/jcode-data/secrets.json` (mode 600). It's kept outside the database, so
     it isn't in the backups. The page only ever shows its last 4 characters.
   - Alternative: put it in the environment file instead. Under **Advanced**, the settings name the variable to read.
     A key saved on the page wins.

     ```sh
     mkdir -p ~/.config/jcode && chmod 700 ~/.config/jcode
     nano ~/.config/jcode/env          # one line: ANTHROPIC_API_KEY=sk-ant-...
     chmod 600 ~/.config/jcode/env
     systemctl --user restart jcode
     ```

**From the server's command line** (same folder and `JCODE_DATA` as for accounts):

| Task | Command |
|---|---|
| Show the AI settings (keys never shown) | `node scripts/admin.mjs ai` |
| Use a local model as the backup AI | `node scripts/admin.mjs ai-backup http://<host>:<port>/v1 <model>` |
| Remove the backup AI | `node scripts/admin.mjs ai-backup off` |

While the primary AI has no key, the backup answers every question. Once a key is added, the backup answers only when
the primary fails, or when the month's budget is used up.

**Settings** (on that page, admin only):
- **Primary AI.** Claude `claude-opus-5-5` by default, at about $0.01–0.02 a reply. `claude-haiku-5-5` costs far less, and
  its hints are somewhat weaker.
- **Fallback AI** (optional). Used when the primary fails, or when the monthly budget is used up and the fallback is a
  local model.
- **Monthly budget.** $10 by default. 0 turns AI off, and an empty box means no cap. Local models never count.
- **Questions per child per day.** 40 for cloud models and 4,000 for local ones by default. A parent can set a lower
  limit, or switch Coach off, for each child on the child's **Edit** form.
- **Usage.** The page shows this month's spending, warns at 80% of the budget, and lists cost by model.

**A local model** (for example Ollama on a computer with a GPU on your network):
1. On that computer, make Ollama listen on the network (`OLLAMA_HOST=0.0.0.0`) and pull a model.
2. In the settings, pick **OpenAI-compatible** and set the base URL to `http://<that computer>:11434/v1`.
3. Type the model name and tick **Local model**.

Local models cost $0, and only the local daily limit applies. Small models are more likely to give the answer away; the
safety check catches that and shows a hint instead.

**Another cloud service** (OpenAI, OpenRouter, DeepSeek, Qwen, …):
1. Pick **OpenAI-compatible**, choose its base URL from the list or type it, and type the model name.
2. Paste its API key, and leave **Local model** unticked.
3. Enter its prices from the service's price page, so the budget counts it.
4. Click **Test connection**, then **Save**.

**What is sent to the AI:** the challenge, the child's code, the test results and suspected mistakes, skill levels and
the question. The child's name, age and family are never sent. Every question and reply is stored, and parents can
read them on the child's page. A reply that would show the solution, or is too long or in the wrong language, is
retried once and otherwise replaced by a written hint.
