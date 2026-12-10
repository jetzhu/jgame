// Shared test helpers: run server.js on a random port.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const dir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

/** Start server.js on a random port with a fresh data directory (removed by stop()). */
export async function startServer(env = {}) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'jcode-test-'));
  const proc = spawn(process.execPath, ['server.js'], { cwd: dir, env: { ...process.env, HOST: '127.0.0.1', PORT: '0', JCODE_DATA: data, ...env } });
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
    fs.rmSync(data, { recursive: true, force: true });
  };
  return { base, proc, data, stop };
}
