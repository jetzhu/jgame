// Admin tasks on the server (not over the web). Prints one-time links; nobody but the person opening the link
// ever sees a password.
//
//   JCODE_DATA=~/srv/jcode-data node scripts/admin.mjs setup              # link to create the first admin account
//   JCODE_DATA=~/srv/jcode-data node scripts/admin.mjs invite             # link for a new family (parent account)
//   JCODE_DATA=~/srv/jcode-data node scripts/admin.mjs reset <username>   # link to set a new password
//   JCODE_DATA=~/srv/jcode-data node scripts/admin.mjs list               # families and accounts
//   JCODE_DATA=~/srv/jcode-data node scripts/admin.mjs ai                 # AI tutor settings (keys never shown)
//   JCODE_DATA=~/srv/jcode-data node scripts/admin.mjs ai-backup <base_url> <model>   # a local model as the backup AI
//   JCODE_DATA=~/srv/jcode-data node scripts/admin.mjs ai-backup off
//   JCODE_DATA=~/srv/jcode-data node scripts/admin.mjs ai-backup-ssh <host> <account> <model> [target]   # the backup AI through SSH
//   JCODE_DATA=~/srv/jcode-data node scripts/admin.mjs ssh-script <account> [target]   # jcode's key, and the script for the AI machine
//   JCODE_DATA=~/srv/jcode-data node scripts/admin.mjs ssh-trust <host> [fingerprint]  # show, then trust, the AI machine's host key
//   JCODE_DATA=~/srv/jcode-data node scripts/admin.mjs mail               # email settings, who gets the weekly email, recent sends
//
// JCODE_URL sets the site address in the printed links (default https://jgame.duckdns.org/jcode/).
import fs from 'node:fs';
import path from 'node:path';
import { Store } from '../src/server/store.js';
import { newToken, tokenHash } from '../src/server/auth.js';
import { TTL } from '../src/server/api.js';
import { cleanSettings, DEFAULT_SETTINGS, NO_PROVIDER } from '../src/server/ai/tutor.js';
import { cleanMail, DEFAULT_MAIL, PASSWORD_ENV } from '../src/server/mail.js';
import { lastWeek, sendTime } from '../src/server/weekly-mail.js';
import { Secrets, makeKeyFile, DEFAULT_KEY_FILE } from '../src/server/ai/secrets.js';
import { cleanFamily } from '../src/server/ai/tutor.js';
import { createTunnels } from '../src/server/ai/tunnel.js';
import { cleanSsh, setupScript, SSH_DEFAULT } from '../src/shared/ssh.js';

const root = path.resolve(import.meta.dirname, '..');
const DATA = path.resolve(process.env.JCODE_DATA || path.join(root, 'data'));
const URL_BASE = (process.env.JCODE_URL || 'https://jgame.duckdns.org/jcode/').replace(/\/?$/, '/');
const content = JSON.parse(fs.readFileSync(path.join(root, 'public/content.json'), 'utf8'));
const store = new Store(DATA, content, { derive: false }); // progress replays are the server's job

const [cmd, arg] = process.argv.slice(2);
const link = (t) => `${URL_BASE}#/invite/${t}`;
const hours = (ms) => `${Math.round(ms / 3600000)} hours`;

try {
  if (cmd === 'setup' || cmd === 'invite') {
    const t = newToken();
    const kind = cmd === 'setup' ? 'admin' : 'parent';
    const ttl = cmd === 'setup' ? TTL.setup : TTL.invite;
    store.addInvite(tokenHash(t), kind, { ttlMs: ttl });
    console.log(`${kind === 'admin' ? 'Admin setup' : 'Family invite'} link (one use, valid ${hours(ttl)}):\n${link(t)}`);
  } else if (cmd === 'reset') {
    const u = arg && store.userByName(arg);
    if (!u || u.role === 'learner') throw new Error(`no parent account named ${arg}`);
    const t = newToken();
    store.addInvite(tokenHash(t), 'reset', { userId: u.id, ttlMs: TTL.reset });
    console.log(`Password reset link for ${u.username} (one use, valid ${hours(TTL.reset)}):\n${link(t)}`);
  } else if (cmd === 'ai' || cmd === 'ai-backup') {
    let s = cleanSettings(store.setting('ai', null) || DEFAULT_SETTINGS);
    if (cmd === 'ai-backup') {
      const [, url, model] = process.argv.slice(2);
      if (url === 'off') s = cleanSettings({ ...s, fallback: NO_PROVIDER });
      else {
        if (!url || !model) throw new Error('usage: admin.mjs ai-backup <base_url> <model>   (or: ai-backup off)');
        s = cleanSettings({ ...s, fallback: { kind: 'openai', base_url: url, model, key_env: '', local: true } });
      }
      store.setSetting('ai', s);
      console.log('saved (the running server uses it from the next question)');
    }
    const keyNote = (p) => (p.key_ref ? ' [key: saved]' : p.key_env ? ` [key: env var ${p.key_env}, if set]` : '');
    const where = (p) => (p.via === 'ssh' ? ` through SSH as ${p.ssh.user}@${p.ssh.host}${p.ssh.port === 22 ? '' : `:${p.ssh.port}`} to ${p.ssh.target} (here: ${p.base_url})` : p.base_url ? ` at ${p.base_url}` : '');
    const show = (p) => (p.kind === 'none' ? 'none' : `${p.kind} ${p.model}${where(p)}${p.local ? ' (local, free)' : ''}${keyNote(p)}`);
    const cap = s.monthly_cap_usd == null ? 'none' : `${s.monthly_cap_usd} USD`;
    console.log(`AI for Coach: ${s.enabled ? 'on' : 'off'}`);
    console.log(`  primary:  ${show(s.primary)}`);
    console.log(`  fallback: ${show(s.fallback)}`);
    console.log(`  monthly cap: ${cap}; per child per day: ${s.daily_cap_cloud} cloud, ${s.daily_cap_local} local`);
    console.log(`  paid (cloud) AI for: ${s.cloud_for === 'all' ? 'every family' : 'families with a Site plan'}; Basic tutor: ${s.basic_concurrency} at once, wait up to ${s.basic_max_wait_s} s`);
    for (const f of store.families()) {
      const fa = store.familyAi(f.id);
      let mode = 'basic';
      try {
        const c = cleanFamily(fa.settings);
        mode = c.mode === 'own' ? `own key (${c.own.kind} ${c.own.model})` : c.mode === 'home' ? `home AI (${c.home.model})` : 'Basic tutor';
      } catch {
        /* settings that no longer validate count as Basic */
      }
      const plan = fa.plan_monthly == null ? 'no plan' : fa.plan_monthly === -1 ? 'plan: no limit' : `plan: ${fa.plan_monthly} a month`;
      console.log(`  family #${f.id} ${f.name}: ${mode}; ${plan}`);
    }
  } else if (cmd === 'ai-backup-ssh') {
    // the backup AI on another machine, through an SSH tunnel jcode keeps open (see ssh-key, ssh-script, ssh-trust)
    const [, host, user, model, target = SSH_DEFAULT.target, port = '22'] = process.argv.slice(2);
    if (!host || !user || !model) throw new Error('usage: admin.mjs ai-backup-ssh <ssh host> <account> <model> [target on that machine, default 127.0.0.1:8001] [ssh port]');
    const s = cleanSettings(store.setting('ai', null) || DEFAULT_SETTINGS);
    const ssh = cleanSsh({ host, user, target, port: Number(port), local_port: s.fallback.ssh?.local_port || SSH_DEFAULT.local_port + 1 });
    const keep = s.fallback.kind === 'openai' ? { key_ref: s.fallback.key_ref, key_env: s.fallback.key_env } : { key_env: '' };
    store.setSetting('ai', cleanSettings({ ...s, fallback: { kind: 'openai', via: 'ssh', ssh, model, local: true, ...keep } }));
    console.log(`saved: the backup AI is ${model} through SSH as ${user}@${host} to ${ssh.target}; the running server connects within 30 seconds`);
  } else if (cmd === 'ssh-key') {
    // jcode's SSH key for tunnels to a local AI (made once), and how to allow it there
    const tunnels = createTunnels({ dir: DATA, log: {} });
    console.log(await tunnels.makeKey());
    tunnels.stopAll();
  } else if (cmd === 'ssh-script') {
    const [, user, target = SSH_DEFAULT.target] = process.argv.slice(2);
    if (!user) throw new Error('usage: admin.mjs ssh-script <account on the AI machine> [target, default 127.0.0.1:8001]   (prints the setup script)');
    const tunnels = createTunnels({ dir: DATA, log: {} });
    process.stdout.write(setupScript({ publicKey: await tunnels.makeKey(), target, user }));
    tunnels.stopAll();
  } else if (cmd === 'ssh-trust') {
    // show the AI machine's SSH fingerprints; with the fingerprint you compared, trust it
    const [, host, fingerprint, port = '22'] = process.argv.slice(2);
    if (!host) throw new Error('usage: admin.mjs ssh-trust <host> [fingerprint to trust] [ssh port]');
    const tunnels = createTunnels({ dir: DATA, log: {} });
    if (!fingerprint) {
      for (const k of await tunnels.scanHost(host, Number(port))) console.log(`${k.fingerprint}  ${k.type}`);
      console.log(tunnels.trusted(host, Number(port)) ? '(trusted already)' : 'Compare with the fingerprints the setup script printed on that machine, then: ssh-trust <host> <fingerprint>');
    } else {
      await tunnels.trustHost(host, Number(port), fingerprint);
      console.log(`trusted ${host}; the running server connects within 30 seconds`);
    }
    tunnels.stopAll();
  } else if (cmd === 'plan') {
    // a family's Site plan: questions a month on the site's paid AI
    const [, id, n] = process.argv.slice(2);
    if (!store.family(Number(id)) || n == null) throw new Error('usage: admin.mjs plan <family id> <questions a month | none | unlimited>');
    const v = n === 'none' ? null : n === 'unlimited' ? -1 : Number(n);
    if (v !== null && !(Number.isInteger(v) && v >= -1)) throw new Error('the plan is a number of questions, none or unlimited');
    store.setFamilyPlan(Number(id), v);
    console.log(`family #${id}: ${v == null ? 'no plan' : v === -1 ? 'no limit' : `${v} questions a month`}`);
  } else if (cmd === 'secret-key') {
    // the key that encrypts saved secrets (AI keys, mail password and sign-in): outside the data folder, kept by the
    // server's JCODE_SECRET_KEY_FILE. Made once; losing it means pasting the keys and signing in to mail again.
    const file = process.env.JCODE_SECRET_KEY_FILE || DEFAULT_KEY_FILE;
    console.log(makeKeyFile(file) ? `made ${file} (mode 600). Restart jcode and saved secrets are encrypted. Keep a copy somewhere safe.` : `${file} already exists; left as it is`);
  } else if (cmd === 'mail') {
    const m = cleanMail(store.setting('mail', null) || DEFAULT_MAIL);
    const pw = new Secrets(DATA, { migrate: false }).get(m.password_ref) ? 'saved' : process.env[PASSWORD_ENV] ? `env var ${PASSWORD_ENV}` : 'none';
    console.log(`Email: ${m.enabled ? 'on' : 'off'}`);
    if (m.auth !== 'password') {
      const signed = new Secrets(DATA, { migrate: false }).get(m.oauth_token_ref) ? '' : ' (sign-in missing: sign in again on the Email settings page)';
      console.log(`  signed in with ${m.auth === 'google' ? 'Google' : 'Microsoft'} as ${m.oauth_account}${signed}; sends through its API`);
      console.log(`  from: ${m.from_name} <${m.oauth_account}>; links to ${m.site_url || '-'}`);
    } else {
      console.log(`  server: ${m.host || '-'}:${m.port} (${m.security}), user ${m.user || '-'}, password: ${pw}`);
      console.log(`  from: ${m.from_name} <${m.from || '-'}>; links to ${m.site_url || '-'}`);
    }
    const w = lastWeek(Date.now());
    const next = sendTime(w, m.send_hour) > Date.now() ? w : lastWeek(sendTime(w, m.send_hour) + 7 * 86400000);
    console.log(`  weekly emails: Mondays from ${m.send_hour}:00; next one covers the week of ${next.start}`);
    const parents = store.q("SELECT username, email, email_verified, weekly_email FROM users WHERE role != 'learner' AND email IS NOT NULL ORDER BY id").all();
    for (const p of parents) console.log(`  ${p.username}: ${p.email} ${p.email_verified ? '(confirmed)' : '(not confirmed)'}, weekly ${p.weekly_email ? 'on' : 'off'}`);
    for (const r of store.recentMail(10)) console.log(`  ${new Date(r.created_at).toLocaleString()} ${r.kind}${r.week_start ? ` ${r.week_start}` : ''} ${r.username || ''} ${r.status}${r.error ? `: ${r.error}` : ''}`);
  } else if (cmd === 'list') {
    console.log(`database: ${store.file}`);
    for (const f of store.families()) console.log(`#${f.id} ${f.name}: parents ${f.parents || '-'}, ${f.learners} learner(s)`);
  } else {
    console.log('usage: node scripts/admin.mjs setup | invite | reset <username> | list | ai | ai-backup <base_url> <model> | ai-backup off | ai-backup-ssh <host> <account> <model> [target] | ssh-key | ssh-script <account> [target] | ssh-trust <host> [fingerprint] | plan <family id> <n|none|unlimited> | mail | secret-key');
    process.exitCode = 2;
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  store.close();
}
