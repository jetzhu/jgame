// Temp folders and child processes for tests and the browser smoke test, cleaned up even when a run is cut short.
//
// - tempDir() makes /tmp/jcode-<name>-XXXXXX and writes the owning process id into it.
// - trackChild() remembers a child process (a test server, headless Chrome).
// - On a normal exit, Ctrl-C, SIGTERM (`timeout`, a stopped task) or SIGHUP, tracked children are killed and
//   tracked folders removed.
// - A SIGKILL can't be caught, so: servers started by tests exit by themselves when their parent goes away
//   (JCODE_EXIT_WITH_PARENT, see server.js), and sweepStale() removes folders whose owner is gone, first killing
//   any process still using them (headless Chrome names its profile folder on its command line).
//
// `node test/support/cleanup.mjs [--dry-run]` runs the sweep by hand.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PREFIX = 'jcode-';
const OWNER = '.jcode-owner';
const LEGACY_AGE_MS = 10 * 60 * 1000; // a folder with no owner file and no Chrome using it (a profile a Chrome helper
// recreated after it was deleted, or one from before owner files) is stale once this old

const dirs = new Set();
const procs = new Set();
let hooked = false;

function hook() {
  if (hooked) return;
  hooked = true;
  process.on('exit', cleanupNow);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.once(sig, () => {
      cleanupNow();
      process.exit(128 + os.constants.signals[sig]);
    });
  }
}

/** A fresh folder in the system temp dir, removed when this process ends (or by a later sweep). */
export function tempDir(name) {
  hook();
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `${PREFIX}${name}-`));
  fs.writeFileSync(path.join(d, OWNER), String(process.pid));
  dirs.add(d);
  return d;
}

export function removeDir(d) {
  dirs.delete(d);
  fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

/** Kill this child when this process ends, however it ends (short of SIGKILL). */
export function trackChild(proc) {
  hook();
  procs.add(proc);
  proc.once('exit', () => procs.delete(proc));
  return proc;
}

/** Synchronous, so it also works inside an 'exit' handler. */
export function cleanupNow() {
  for (const p of procs) {
    try {
      p.kill('SIGKILL');
    } catch {}
  }
  procs.clear();
  for (const d of dirs) {
    try {
      fs.rmSync(d, { recursive: true, force: true });
    } catch {}
  }
  dirs.clear();
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
};

/** Wait (up to 3 s) until these processes have exited. Synchronous: the sweep runs before a test starts. */
function waitGone(pids) {
  const end = Date.now() + 3000;
  const nap = new Int32Array(new SharedArrayBuffer(4));
  while (pids.some(alive) && Date.now() < end) Atomics.wait(nap, 0, 0, 50);
}

/** This user's processes with their command lines (Linux /proc only; elsewhere none). */
function processes() {
  if (!fs.existsSync('/proc/self/cmdline')) return [];
  const me = process.getuid?.();
  const out = [];
  for (const name of fs.readdirSync('/proc')) {
    const pid = Number(name);
    if (!pid || pid === process.pid) continue;
    try {
      if (fs.statSync(`/proc/${name}`).uid !== me) continue;
      // Chrome rewrites its command line (arguments joined by spaces, not NULs), so search the whole text.
      out.push({ pid, cmd: fs.readFileSync(`/proc/${name}/cmdline`, 'utf8').replaceAll('\0', ' ') });
    } catch {} // the process ended while we looked
  }
  return out;
}

/** Profile folders named by headless Chrome processes: --user-data-dir=<tmp>/jcode-... */
function chromeProfiles(tmp) {
  const re = new RegExp(`--user-data-dir=(${tmp.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/${PREFIX}[^\\s/]+)`);
  return processes().flatMap(({ pid, cmd }) => {
    const m = cmd.match(re);
    return m ? [{ pid, dir: m[1] }] : [];
  });
}

/**
 * Remove a headless Chrome profile once every Chrome process using it has gone. The browser process exits before its
 * helpers (the network service writes HSTS and connection state on the way out), and a helper still running
 * recreates the folder after it is deleted. Helpers still there after `ms` are killed.
 */
export async function removeProfile(dir, ms = 5000) {
  const tmp = path.dirname(dir);
  const users = () => chromeProfiles(tmp).filter((c) => c.dir === dir).map((c) => c.pid);
  const end = Date.now() + ms;
  while (users().length && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
  const left = users();
  for (const pid of left) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {}
  }
  if (left.length) waitGone(left);
  removeDir(dir);
}

/** Remove jcode temp folders left by runs that were killed. Folders of runs still going are kept. */
export function sweepStale({ dryRun = false, log = () => {} } = {}) {
  const tmp = os.tmpdir();
  const me = process.getuid?.();
  const removed = [];
  let names = [];
  try {
    names = fs.readdirSync(tmp);
  } catch {
    return removed;
  }
  const chrome = chromeProfiles(tmp);
  for (const name of names) {
    if (!name.startsWith(PREFIX)) continue;
    const d = path.join(tmp, name);
    let st;
    try {
      st = fs.lstatSync(d);
    } catch {
      continue;
    }
    if (!st.isDirectory() || (me !== undefined && st.uid !== me)) continue;
    let owner = 0;
    try {
      owner = Number(fs.readFileSync(path.join(d, OWNER), 'utf8')) || 0;
    } catch {}
    const pids = chrome.filter((c) => c.dir === d).map((c) => c.pid);
    // A live run writes the owner file before it starts Chrome, so Chrome on a folder without one is left over
    // (Chrome recreates its profile folder if the folder is deleted while it still runs).
    const stale = owner ? !alive(owner) : pids.length > 0 || Date.now() - st.mtimeMs > LEGACY_AGE_MS;
    if (!stale) continue;
    log(`${dryRun ? 'would remove' : 'removing'} ${d}${pids.length ? ` (stopping pid ${pids.join(', ')})` : ''}`);
    removed.push(d);
    if (dryRun) continue;
    for (const pid of pids) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {}
    }
    waitGone(pids); // or Chrome writes the folder back
    try {
      fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch (e) {
      log(`  could not remove ${d}: ${e.message}`);
    }
  }
  // Chrome still running on a profile folder that is already gone (removed by hand, or by an older sweep).
  const orphans = chrome.filter((c) => !removed.includes(c.dir) && !fs.existsSync(c.dir));
  if (orphans.length) log(`${dryRun ? 'would stop' : 'stopping'} headless Chrome without its folder: pid ${orphans.map((c) => c.pid).join(', ')}`);
  if (!dryRun) {
    for (const { pid } of orphans) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {}
    }
  }
  return removed;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dryRun = process.argv.includes('--dry-run');
  const n = sweepStale({ dryRun, log: (m) => console.log(m) }).length;
  console.log(n ? `${n} folder(s) ${dryRun ? 'to remove' : 'removed'}` : 'nothing to clean up');
}
