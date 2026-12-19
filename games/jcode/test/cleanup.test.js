// A test run that is cut short must not leave a server running or temp folders behind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir, removeDir, sweepStale } from './support/cleanup.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
async function gone(pid, ms = 6000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (!alive(pid)) return true;
  return false;
}

/** A child "test run": starts a server through the shared helper, reports it, then waits to be killed. */
async function startRun() {
  const code = `import { startServer } from ${JSON.stringify(path.join(here, 'helpers.js'))};
    const s = await startServer();
    console.log(JSON.stringify({ server: s.proc.pid, data: s.data }));
    setInterval(() => {}, 1000);`;
  const run = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  const info = await new Promise((resolve, reject) => {
    let buf = '';
    run.stdout.on('data', (d) => {
      buf += d;
      const line = buf.split('\n').find((l) => l.startsWith('{'));
      if (line) resolve(JSON.parse(line));
    });
    run.on('exit', (c) => reject(new Error(`run exited ${c}`)));
  });
  return { run, ...info };
}

test('a run stopped with SIGTERM (timeout, Ctrl-C) stops its server and removes its folder', async () => {
  const { run, server, data } = await startRun();
  assert.ok(alive(server) && fs.existsSync(data));
  run.kill('SIGTERM');
  assert.ok(await gone(server), 'the server stopped');
  assert.ok(!fs.existsSync(data), 'the data folder is gone');
});

test('a run killed with SIGKILL: its server exits by itself, and the next sweep removes the folder', async () => {
  const { run, server, data } = await startRun();
  run.kill('SIGKILL');
  assert.ok(await gone(server), 'the server noticed its parent was gone and exited');
  assert.ok(fs.existsSync(data), 'nothing could clean up yet');
  assert.ok(sweepStale().includes(data));
  assert.ok(!fs.existsSync(data));
});

test('the sweep keeps folders of runs that are still going', () => {
  const mine = tempDir('sweep-check');
  assert.ok(!sweepStale().includes(mine));
  assert.ok(fs.existsSync(mine));
  removeDir(mine);
});
