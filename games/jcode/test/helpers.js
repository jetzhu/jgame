// Shared test helpers: run server.js on a random port.
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { tempDir, removeDir, trackChild, sweepStale } from './support/cleanup.mjs';

const dir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
sweepStale(); // folders and servers left by earlier runs that were killed

/** Start server.js on a random port with a fresh data directory (removed by stop()). */
export async function startServer(env = {}) {
  const data = tempDir('test');
  const proc = trackChild(
    spawn(process.execPath, ['server.js'], { cwd: dir, env: { ...process.env, HOST: '127.0.0.1', PORT: '0', JCODE_DATA: data, JCODE_EXIT_WITH_PARENT: '1', ...env } }),
  );
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start')), 5000);
    proc.stdout.on('data', (d) => {
      const m = String(d).match(/http:\/\/([\d.]+:\d+)/);
      if (m) {
        clearTimeout(timer);
        resolve(`http://${m[1]}`);
      }
    });
    proc.on('exit', (code) => reject(new Error(`server exited (${code})`)));
  });
  const stop = async () => {
    if (proc.exitCode === null) {
      const exited = new Promise((r) => proc.once('exit', r));
      proc.kill();
      await exited;
    }
    removeDir(data);
  };
  return { base, proc, data, stop };
}

/** A browser-like HTTP client with a cookie jar, for API tests. */
export function makeClient(base) {
  const jar = new Map();
  const c = {
    jar,
    async req(method, p, body) {
      const res = await fetch(base + p, {
        method,
        headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') },
        body: body ? JSON.stringify(body) : undefined,
      });
      for (const sc of res.headers.getSetCookie()) {
        const [kv] = sc.split(';');
        const [k, v] = kv.split('=');
        if (/Max-Age=0/.test(sc)) jar.delete(k);
        else jar.set(k, v);
      }
      const data = await res.json().catch(() => null);
      return { status: res.status, ...data };
    },
    get: (p) => c.req('GET', p),
    post: (p, b = {}) => c.req('POST', p, b),
    put: (p, b = {}) => c.req('PUT', p, b),
  };
  return c;
}

/** Run scripts/admin.mjs against a test server's data dir. */
export const adminCli = (data, ...args) =>
  execFileSync(process.execPath, ['scripts/admin.mjs', ...args], { cwd: dir, env: { ...process.env, JCODE_DATA: data, JCODE_URL: 'http://x/jcode/' }, encoding: 'utf8' });
