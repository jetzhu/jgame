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

- **The admin can also create family invites in the app:** sign in, open **⚙️ Site admin** (top right, admin accounts only), then **Invite another family**.
- **A parent forgot their password:** three ways.
  - **By themselves:** **Forgot your password?** on the sign-in page emails a link to the address they confirmed for
    the weekly summary. The link works once, for 1 hour. This needs email set up (see "Email"). The page gives the same
    answer whether or not the account exists, so it can't be used to find out who has one. Each account has at most
    one emailed link open at a time: asking again within the hour sends nothing (the first link still works), so
    nobody can flood a parent's inbox or use up their resets. Also at most 30 reset emails an hour for the whole site,
    and 5 requests per 15 minutes from one address. Emails sent are in the mail log (kind `reset`).
  - **From the admin page:** **⚙️ Site admin → Families and accounts → Reset password link** next to their name. Send the link
    privately; it works once, for 24 hours.
  - **On the server:** `node scripts/admin.mjs reset <username>` (the table above). This also works when you, the
    admin, are locked out.

  Using any reset link signs that account out everywhere and ends its other open reset links. Reset emails always
  link to the site address saved on the Email settings page, never to the address a request came from.
- **Because a confirmed address can reset the password**, setting or changing it on the Family page asks for the
  parent's password, and the old confirmed address gets a notice. These password checks (and "Confirm it's you"
  below) have their own lockout, 8 wrong tries per 15 minutes per account, separate from signing in, so strangers
  typing wrong passwords at the sign-in page can't block a parent who is already signed in. The confirmed address also gets a notice whenever
  the password is changed with a reset link (mail log kind `notice`).
- **"Confirm it's you":** the Email settings and AI settings pages, inviting a family and making reset links first ask
  the admin to type their password again. After that, that browser can make such changes for 10 minutes. This stops
  someone who finds the admin signed in from pointing the site's email at their own mail server (and so receiving
  reset links), or sending the saved mail password or AI keys somewhere else. Restarting the service asks again.
  The **Send test email** button only uses the saved mail password with the saved server and account; to test a
  different server, type its password on the page.
- **Trusted computers stay trusted after a password reset.** If a parent thinks someone else's computer was trusted,
  turn kid sign-in off there, or ask for a way to remove trusted computers (there isn't one yet).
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

### Release tags

Stable versions of jcode are marked with annotated git tags named `jcode-vMAJOR.MINOR.PATCH` (the repo holds other games, so the name says whose version it is).
- **List them:** `git tag -l 'jcode-v*' -n9` shows each tag with its notes.
- **See what changed since one:** `git log --oneline jcode-v1.0.0..main -- games/jcode`.
- **Go back to one:** the site always runs the head of `main`, so put the old code back on `main`. Run `git checkout jcode-v1.0.0 -- games/jcode`, then commit and push. The database is kept: migrations only add tables and columns, and older code ignores the ones it doesn't know.
- **Tag a new release:** `git tag -a jcode-v1.1.0 -m "…"` on the commit that is live, then `git push origin jcode-v1.1.0`. Bump the minor number for new features and the patch number for fixes only.

### Leftovers from test runs

The tests and the browser test (`npm run e2e`) start their own jcode server, and the browser test starts headless Chrome. They use temp folders named `/tmp/jcode-*`.
- **Normal end, Ctrl-C, or `timeout`:** everything is stopped and removed straight away.
- **A run killed with `kill -9`:** the test server exits on its own. Chrome and the folders stay until the next test run, which removes them before it starts.
- **To clean up by hand:** run `npm run clean-tmp` in `games/jcode`. To see what it would remove first, run `npm run clean-tmp -- --dry-run`. It only touches folders whose run has ended, so it's safe while another test run is going.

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
2. Sign in as the admin, open **⚙️ Site admin → AI tutor settings**, paste the key into **API key** under Primary AI, and click
   **Test connection**, then **Save**.
   - The key is saved on the server in `~/srv/jcode-data/secrets.json` (mode 600, encrypted once there is a key file:
     see below). It's kept outside the database, so it isn't in the backups. The page only ever shows its last 4
     characters.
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
| The backup AI through SSH | `node scripts/admin.mjs ai-backup-ssh <host> <account> <model> [127.0.0.1:<port>]` |
| jcode's SSH key and the setup script | `node scripts/admin.mjs ssh-script <account> [127.0.0.1:<port>]` |
| Show, then trust, the AI machine's SSH fingerprint | `node scripts/admin.mjs ssh-trust <host> [fingerprint]` |
| Give a family a Site plan | `node scripts/admin.mjs plan <family id> <questions a month \| none \| unlimited>` |
| Make the key that encrypts saved secrets | `node scripts/admin.mjs secret-key` |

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

**A local model on another machine, through SSH** (encrypted; the model can then listen on that machine's
127.0.0.1 only). jcode's server keeps an SSH tunnel open to that machine with its own key, which may only reach the
model's port (no shell, no other ports).
1. **⚙️ Site admin → AI tutor settings**, OpenAI-compatible, **How jcode reaches it: Through SSH**. Fill in the SSH
   server, the account on it, and the model's address as seen there (usually `127.0.0.1:<port>`).
2. **Make jcode's key**, then copy or download the script shown, and run it on that machine as that account
   (`sh jcode-ssh-setup.sh`). It adds jcode's key to `~/.ssh/authorized_keys` with
   `restrict,port-forwarding,permitopen="<model address>"`, checks the model answers, and prints the machine's
   SSH fingerprints. Running it again is safe.
3. **Show its fingerprints** on the admin page, compare them with what the script printed, then **Yes, trust this
   machine**.
4. **Save**. The page shows "Connected through SSH" within a few seconds; the tunnel reconnects by itself. **Test
   connection** checks the model through it.

From the command line instead: `node scripts/admin.mjs ssh-script <account> [model address]` prints jcode's key and
the script; `ssh-trust <host>` prints the fingerprints, `ssh-trust <host> <fingerprint>` trusts one;
`ai-backup-ssh <host> <account> <model> [model address]` makes it the backup AI. The running server picks these up
within 30 seconds.

- Only the host key whose fingerprint you compared is trusted. jcode's key may only forward to the model's address:
  no commands (`command="/bin/false"`), no pty or agent, no listening ports on that machine (needs OpenSSH 7.8+ there).
- On jcode's server, the tunnel's local end is `127.0.0.1:<port>` (18001, or 18002 for the second AI). Any account on
  jcode's server could connect to it; that machine has one account, so this is fine.
- jcode's key and the trusted host keys are in `~/srv/jcode-data/ssh` (mode 700), not in the backups. Losing them
  only means making a new key and running the script again.
- To stop using it: choose **By its address** or another provider and save; remove the `jcode-tunnel@…` line from
  `~/.ssh/authorized_keys` on the model's machine.
- Errors on the page: *refused jcode's key* (run the script as that account), *identity changed* (check the
  fingerprints again: the machine was reinstalled, or something is in between), *nothing accepts SSH*, *can't be
  reached*, *port on jcode's server is in use* (pick another). Tunnel state changes are also in
  `journalctl --user -u jcode`.

**Another cloud service** (OpenAI, OpenRouter, DeepSeek, Qwen, …):
1. Pick **OpenAI-compatible**, choose its base URL from the list or type it, and type the model name.
2. Paste its API key, and leave **Local model** unticked.
3. Enter its prices from the service's price page, so the budget counts it.
4. Click **Test connection**, then **Save**.

**Whose AI answers** (for each question, the first that can):
1. **The family's own key.** Any parent sets it on the Family page (**AI tutor → Change…**, after "confirm it's you"):
   Claude, OpenAI, OpenRouter or another OpenAI-compatible service, with a monthly $ limit. Their money: the site's
   budget and daily limits don't apply, only the parent's per-child limit. Only public https addresses are accepted;
   addresses on the site's own network are refused, also when a name resolves to one.
2. **The site's paid (cloud) AI**, for families with a **Site plan** (questions a month, set per family under
   **Families** on the AI tutor settings page or with `node scripts/admin.mjs plan <family id> <n|none|unlimited>`),
   or for every family if **Who uses the site's paid AI** says so. The monthly budget and daily limits apply.
3. **The Basic tutor**: the site's local model, free for every family. A fair queue shares it: **Answers at once**
   (2 by default) are worked on together, waiting questions go in order of how much their family used Basic today, and
   a kid who would wait longer than **Longest wait** (20 s) gets the written hint at once. Kids see a "Basic" label on
   its replies; parents see a note recommending their own key.
4. **Written hints**, when none of the above can answer.

A family can also pick **AI on your computer**: Ollama or LM Studio on the kid's computer. The kid's browser talks to it
(`http://localhost` works from the https site; another computer or an iPad needs https). The server prepares the
request without the reference solution and checks the reply like any other. If the browser can't reach it, the site's
AI answers instead. Ollama needs `OLLAMA_ORIGINS` set to the site's address; LM Studio needs **Enable CORS**.

The **Families** table shows each family's choice, this month's answers by source, how often Basic was busy, the
average wait, and what the site spent.

**Saved keys are encrypted** when the server has a key file (the service sets `JCODE_SECRET_KEY_FILE` to
`~/.config/jcode/secret.key`). Make it once with `node scripts/admin.mjs secret-key` and restart jcode: secrets.json
is then sealed with AES-256-GCM. **Keep a copy of the key file somewhere safe**: without it, the saved AI keys and the
mail sign-in can't be read, and must be pasted (or signed in) again. Without a key file, secrets stay in plain
secrets.json (mode 600), as before.

**What is sent to the AI:** the challenge, the child's code, the test results and suspected mistakes, skill levels and
the question. The child's name, age and family are never sent. Every question and reply is stored, and parents can
read them on the child's page. A reply that would show the solution, or is too long or in the wrong language, is
retried once and otherwise replaced by a written hint.

## Email (weekly summaries)

jcode can email parents their weekly summary every Monday morning. It sends from a mail account you set up once. Until
then nothing is emailed, and the rest of the site works as before.

**Set it up** (admin): sign in, open **⚙️ Site admin → Email settings**, tick **Send emails**, and choose how jcode signs in
to the mail account. A spare account just for jcode is a good idea.

- **Sign in with Microsoft** (Outlook.com, Hotmail, Live, Microsoft 365). Outlook.com and Hotmail no longer accept
  passwords from apps, app passwords included (the test then fails with `EAUTH 535 5.7.3`). Register jcode with
  Microsoft once (the page lists the steps): at entra.microsoft.com, App registrations → New registration, account
  types "Accounts in any organizational directory and personal Microsoft accounts", then Authentication → Add a platform → Mobile and desktop applications with
  `https://login.microsoftonline.com/common/oauth2/nativeclient` (personal accounts fail with "must include a redirect_uri" without it); then
  Authentication → "Allow public client flows" → Yes. A personal Microsoft account may first need a free Azure account
  (azure.microsoft.com/free) to get a directory. Paste the Application (client) ID, click **Sign in with Microsoft**,
  open microsoft.com/devicelogin, type the code shown, and sign in with the mail account. A full step-by-step guide for parents, Azure free account included, is at
  `#/help/mail-microsoft` (linked from the Microsoft setup steps on Email settings). Mail then goes through
  Microsoft Graph (permission: send mail only), not SMTP, which new Hotmail mailboxes often refuse even when signed in.
- **Sign in with Google** (Gmail, Google Workspace). At console.cloud.google.com: a project, the Gmail API enabled, the
  consent screen (External, **published** "In production": in Testing the sign-in ends after 7 days), the scope
  `…/auth/gmail.send`, and a Web application client whose redirect URI is the one shown on the page
  (`<site>/api/mail/oauth/callback`). Paste the client ID and secret and click **Sign in with Google**; Google warns
  the app is unverified (it's yours: Advanced → Go to jcode). Mail goes through the Gmail API (send only). Gmail also
  still takes an app password (myaccount.google.com/apppasswords) with the password option.
- **Password or app password** (iCloud, Yahoo, QQ, 163, others): pick the service or type the SMTP server, port and
  security, the user name and its **app password** (not the normal password; most services offer one once 2-step
  sign-in is on; QQ and 163 call it an authorization code, 授权码). **Send from** is filled in from the user name.

Then **Save** and **Send test email** to yourself. Check the spam folder the first time.

A sign-in's refresh token and the Google client secret are kept in `~/srv/jcode-data/secrets.json` like the password
(never in the database, backups or the page). **Sign out** on the page forgets the token (the client ID and secret stay,
so signing in again is one click). If a sign-in is taken back (or a personal Microsoft account is unused for about 90
days), sends fail with `oauth_signin_again` in the recent emails list: sign in again. To take jcode's permission back
from the account's side: account.live.com/consent/Manage (Microsoft) or myaccount.google.com/permissions (Google).

The password is kept on the server in `~/srv/jcode-data/secrets.json` (mode 600), not in the database or the backups.
The page only shows its last 4 characters. Alternative: put `JCODE_SMTP_PASSWORD=...` in `~/.config/jcode/env` and run
`systemctl --user restart jcode` (a password saved on the page wins).

**Each parent** (Family page, **Weekly summary by email**):

1. Type your address and tick **Email me the weekly summary every Monday**, then **Save**.
2. Open the link in the confirmation email (valid 3 days). Nothing else is sent to an address until it is confirmed.
3. Optional: **Email last week's summary now** sends it at once (this doesn't replace Monday's email).

**How sending works:**
- On Monday from the hour set on the settings page (8:00 by default, server time), each parent gets one email for the
  week that just ended (Monday–Sunday), with a section per child. If the server was down then, it sends when it's back,
  the same week. Weeks that ended before a parent turned the email on are not sent.
- The AI note is added if the parent ticked it and the AI is available; it counts toward the monthly AI budget (free on
  a local model). If the AI fails, the email goes without it.
- A failed send is retried an hour later, up to 3 times for that week. The settings page lists recent emails and errors.
- Every email has a **Stop these emails** link that turns the weekly email off without signing in.

**From the server's command line:** `node scripts/admin.mjs mail` shows the settings (never the password), which
parents get the weekly email, and the last 10 emails sent or tried. Logs: `journalctl --user -u jcode | grep 'weekly email'`.

**Common errors** (shown after a test, and in the recent emails list):
- `EAUTH`: wrong user name or password, or the service wants an app password. From Outlook.com or Hotmail: use
  **Sign in with Microsoft**.
- `oauth_public_client`: in the Microsoft app registration, turn on "Allow public client flows".
- `oauth_account_type`: the Microsoft app's supported account types must include personal accounts.
- `oauth_signin_again`: the sign-in ended; sign in again on the page.
- `ECONNECTION` / `ETIMEDOUT`: wrong server or port, or the port is blocked. Try 465 with TLS or 587 with STARTTLS.
- A message about the sender: many services only send from the account's own address. Set **Send from** to it.

