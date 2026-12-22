// Shared headless-Chrome helpers for scripts/e2e.mjs and scripts/shots.mjs (DevTools protocol, no extra deps).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME || 'google-chrome';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Children and profile folders still to clean up. A run that throws, is interrupted (Ctrl-C, a timeout's SIGTERM)
// or forgets stop() used to leave headless Chrome running for days and its profile folder in /tmp.
const live = new Set();
/** Chrome runs in its own process group (spawned detached), so one signal reaches its zygote, GPU and renderer
 * children too; killing only the main process let them outlive the run and keep writing into the profile. */
function killTree(proc) {
  try { process.kill(-proc.pid, 'SIGKILL'); } catch { try { proc.kill('SIGKILL'); } catch {} }
}
function cleanupAll() {
  for (const c of live) killTree(c.proc);
  for (const c of live) if (c.profile) try { fs.rmSync(c.profile, { recursive: true, force: true, maxRetries: 5 }); } catch {}
  live.clear();
}
process.on('exit', cleanupAll);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => process.exit(130));
process.on('uncaughtException', (e) => { console.error(e); process.exit(1); });
process.on('unhandledRejection', (e) => { console.error(e); process.exit(1); });

/**
 * server.js on a free port, or on `port` (a restart on the same address); `env` is added to its environment (e.g.
 * RIFT_DATA). stop() sends SIGTERM, like systemd, and resolves when the process has exited.
 */
export async function startServer({ port = 0, env = {} } = {}) {
  const proc = spawn(process.execPath, ['server.js'], { cwd: path.join(here, '..'), env: { ...process.env, PORT: String(port), ...env } });
  const entry = { proc };
  live.add(entry);
  const exited = new Promise((r) => proc.once('exit', r));
  const base = await new Promise((resolve, reject) => {
    proc.stdout.on('data', (d) => {
      const m = String(d).match(/http:\/\/[\d.]+:\d+/);
      if (m) resolve(m[0] + '/');
    });
    proc.on('exit', (c) => reject(new Error(`server exited ${c}`)));
  });
  return {
    base,
    stop: () => {
      live.delete(entry);
      if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGTERM');
      return exited;
    },
  };
}

export async function startChrome(size = '1400,850') {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rift-e2e-'));
  const proc = spawn(CHROME, ['--headless=new', '--no-sandbox', '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--window-size=${size}`, '--autoplay-policy=no-user-gesture-required', 'about:blank'], { detached: true });
  const entry = { proc, profile };
  live.add(entry);
  const port = await new Promise((resolve, reject) => {
    proc.stderr.on('data', (d) => {
      const m = String(d).match(/ws:\/\/[^:]+:(\d+)\//);
      if (m) resolve(m[1]);
    });
    proc.on('exit', (c) => reject(new Error(`chrome exited ${c}`)));
  });
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    }
    if (m.method === 'Page.javascriptDialogOpening') ws.send(JSON.stringify({ id: ++id, method: 'Page.handleJavaScriptDialog', params: { accept: true } }));
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value || a.description).join(' '));
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const i = ++id;
      pending.set(i, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
      ws.send(JSON.stringify({ id: i, method, params }));
    });
  await send('Page.enable');
  await send('Runtime.enable');
  return {
    send,
    errors,
    async stop() {
      ws.close();
      const exited = proc.exitCode !== null || proc.signalCode !== null ? null : new Promise((r) => proc.once('exit', r));
      killTree(proc);
      await exited;
      await sleep(200); // the children die a moment after the main process
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      live.delete(entry);
    },
  };
}


/** page helpers bound to one Chrome + base URL */
export function pageHelpers(chrome, base) {
  async function js(expr) {
    const r = await chrome.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`${expr}\n→ ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
    return r.result.value;
  }
  async function waitFor(expr, ms = 20000, what = expr) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await js(`!!(${expr})`)) return;
      await sleep(100);
    }
    throw new Error(`timed out waiting for: ${what}`);
  }
  /** load base + hash as a fresh page. Navigating to the URL already shown only changes the hash (a same-document
   *  navigation, no loaderId), which would keep the page and its caches from the last scene: reload then. The old
   *  document is marked, so the wait cannot pass on it before the new one has replaced it. */
  async function open(hash) {
    await js('window.__cdpOld = true');
    const r = await chrome.send('Page.navigate', { url: base + hash });
    if (!r.loaderId) await chrome.send('Page.reload');
    await sleep(300);
    await waitFor('!window.__cdpOld && document.readyState === "complete"');
  }
  async function screenshot(file) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const { data } = await chrome.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
  }
  return { js, waitFor, open, screenshot };
}
