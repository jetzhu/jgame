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

## AI tutor (from M4)

API keys go only in `~/.config/jcode/env` (mode 600), never in the repo. For example:

```sh
ANTHROPIC_API_KEY=...
```

Restart the service after changing the file: `systemctl --user restart jcode`. Other tutor settings (provider, model,
monthly budget, daily message limits) are set on the admin page, not in this file.
