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
    const show = (p) => (p.kind === 'none' ? 'none' : `${p.kind} ${p.model}${p.base_url ? ` at ${p.base_url}` : ''}${p.local ? ' (local, free)' : ''}${keyNote(p)}`);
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
    console.log('usage: node scripts/admin.mjs setup | invite | reset <username> | list | ai | ai-backup <base_url> <model> | ai-backup off | plan <family id> <n|none|unlimited> | mail | secret-key');
    process.exitCode = 2;
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  store.close();
}
