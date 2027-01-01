// jcode server, behind Caddy at https://jgame.duckdns.org/jcode/ (prefix stripped by handle_path).
// Learner code never runs here: Python runs in the browser (Pyodide in a Web Worker).
// This serves public/, /healthz and the /api/* routes, with learner data in SQLite under $JCODE_DATA.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createApp, PUBLIC_DIR } from './src/server/app.js';
import { Store } from './src/server/store.js';
import { createTutor } from './src/server/ai/tutor.js';
import { Secrets } from './src/server/ai/secrets.js';
import { createTunnels } from './src/server/ai/tunnel.js';
import { createMailer } from './src/server/mail.js';
import { createWeeklyMail } from './src/server/weekly-mail.js';

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 3102);
const DATA = path.resolve(process.env.JCODE_DATA || path.join(import.meta.dirname, 'data'));
const BASE = process.env.JCODE_BASE || ''; // URL prefix in production (/jcode), for cookie paths

// The engine needs the compiled content; build.mjs writes it.
const contentFile = path.join(PUBLIC_DIR, 'content.json');
const raw = fs.readFileSync(contentFile);
const content = JSON.parse(raw);
const contentHash = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 12);

const store = new Store(DATA, content, { contentHash });
const backup = () => {
  try {
    const f = store.backup();
    if (f) console.log(`backup: ${f}`);
  } catch (e) {
    console.error('backup failed:', e.message);
  }
};
backup();
const timer = setInterval(backup, 6 * 3600 * 1000);
timer.unref();

// Reference solutions for the AI tutor (built next to public/, never served).
const solutionsFile = path.join(import.meta.dirname, 'build', 'solutions.json');
const solutions = fs.existsSync(solutionsFile) ? JSON.parse(fs.readFileSync(solutionsFile, 'utf8')) : {};
const secrets = new Secrets(DATA); // one per process: AI keys and the email password share the file
const tunnels = createTunnels({ dir: DATA }); // SSH tunnels to the site's local AI, when the admin chose SSH
const tutor = createTutor({ store, solutions, secrets, tunnels });

// Weekly summary emails: checked every 10 minutes (and soon after a start, to catch up after downtime).
const mailer = createMailer({ store, secrets });
const weeklyMail = createWeeklyMail({ store, mailer, tutor });
const mailTick = () => weeklyMail.tick().catch((e) => console.error('weekly email:', e.message));
setTimeout(mailTick, 60 * 1000).unref();
setInterval(mailTick, 10 * 60 * 1000).unref();

const server = createApp({ store, tutor, mailer, weeklyMail, base: BASE });
server.listen(PORT, HOST, () => console.log(`jcode on http://${HOST}:${server.address().port} (data: ${DATA})`));

let stopping = false;
function shutdown() {
  if (stopping) return;
  stopping = true;
  tunnels.stopAll();
  server.close(() => {
    store.close();
    process.exit(0);
  });
  server.closeIdleConnections();
  setTimeout(() => process.exit(0), 3000).unref(); // a browser holding a connection open must not keep us alive
}
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, shutdown);

// Tests start the server as a child process. Exit when that test run ends, even if the run was killed
// and could not stop us: our stdin is a pipe from the parent, and it closes when the parent goes away.
if (process.env.JCODE_EXIT_WITH_PARENT === '1') {
  process.stdin.on('end', shutdown);
  process.stdin.on('close', shutdown);
  process.stdin.resume();
}
