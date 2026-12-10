// Admin tasks on the server (not over the web). Prints one-time links; nobody but the person opening the link
// ever sees a password.
//
//   JCODE_DATA=~/srv/jcode-data node scripts/admin.mjs setup              # link to create the first admin account
//   JCODE_DATA=~/srv/jcode-data node scripts/admin.mjs invite             # link for a new family (parent account)
//   JCODE_DATA=~/srv/jcode-data node scripts/admin.mjs reset <username>   # link to set a new password
//   JCODE_DATA=~/srv/jcode-data node scripts/admin.mjs list               # families and accounts
//
// JCODE_URL sets the site address in the printed links (default https://jgame.duckdns.org/jcode/).
import fs from 'node:fs';
import path from 'node:path';
import { Store } from '../src/server/store.js';
import { newToken, tokenHash } from '../src/server/auth.js';
import { TTL } from '../src/server/api.js';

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
  } else if (cmd === 'list') {
    console.log(`database: ${store.file}`);
    for (const f of store.families()) console.log(`#${f.id} ${f.name}: parents ${f.parents || '-'}, ${f.learners} learner(s)`);
  } else {
    console.log('usage: node scripts/admin.mjs setup | invite | reset <username> | list');
    process.exitCode = 2;
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  store.close();
}
