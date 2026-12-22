// server.js over real HTTP and WebSocket: spawned on port 0 with a fixture public/ folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const dir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function startServer(env = {}) {
  const proc = spawn(process.execPath, ['server.js'], {
    cwd: dir,
    env: { ...process.env, HOST: '127.0.0.1', PORT: '0', PUBLIC_DIR: path.join(dir, 'test', 'fixtures', 'public'), RIFT_DATA: '', ...env },
  });
  let stderr = '';
  proc.stderr.on('data', (d) => (stderr += d));
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start: ${stderr}`)), 5000);
    proc.stdout.on('data', (d) => {
      const m = String(d).match(/rift command on http:\/\/([\d.]+:\d+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    proc.on('exit', (code) => reject(new Error(`server exited (${code}): ${stderr}`)));
  });
  const exited = new Promise((r) => proc.once('exit', (code, signal) => r({ code, signal })));
  /** SIGTERM (like systemd); resolves with the exit code and signal */
  const stop = () => {
    if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGTERM');
    return exited;
  };
  return { base, stop, stderr: () => stderr };
}

/** Raw HTTP request, so paths like /../x reach the server unnormalized. */
function request(base, method, p) {
  const [host, port] = base.split(':');
  return new Promise((resolve, reject) => {
    const req = http.request({ host, port, method, path: p }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

function client(base) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://${base}/ws`);
    ws.msgs = [];
    ws.on('message', (d) => ws.msgs.push(JSON.parse(d)));
    ws.cmd = (m) => ws.send(JSON.stringify(m));
    ws.wait = async (pred, ms = 3000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        const m = ws.msgs.find(pred);
        if (m) return m;
        await sleep(5);
      }
      throw new Error(`timed out; last messages: ${JSON.stringify(ws.msgs.slice(-4))}`);
    };
    /** The newest room state that matches. */
    ws.room = (pred) => ws.wait((m) => m.t === 'room' && pred(m.room)).then(() => ws.msgs.filter((m) => m.t === 'room').at(-1).room);
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}

let srv;
test.before(async () => {
  srv = await startServer();
});
test.after(() => srv?.stop());

test('healthz, status and static files', async () => {
  const h = await request(srv.base, 'GET', '/healthz');
  assert.equal(h.status, 200);
  assert.equal(h.body.trim(), 'ok');
  const s = await request(srv.base, 'GET', '/status');
  assert.equal(s.status, 200);
  const st = JSON.parse(s.body);
  assert.deepEqual(Object.keys(st).sort(), ['players', 'rooms', 'running', 'uptime']);
  const idx = await request(srv.base, 'GET', '/');
  assert.equal(idx.status, 200);
  assert.match(idx.headers['content-type'], /text\/html/);
  assert.equal(idx.headers['cache-control'], 'no-cache');
  assert.equal(idx.headers['x-content-type-options'], 'nosniff');
  assert.match(idx.body, /fixture/);
  const j = await request(srv.base, 'GET', '/sub/data.json');
  assert.equal(j.headers['content-type'], 'application/json');
  assert.equal(j.headers['cache-control'], 'public, max-age=3600');
  const head = await request(srv.base, 'HEAD', '/sub/data.json');
  assert.equal(head.status, 200);
  assert.equal(head.body, '');
  assert.equal((await request(srv.base, 'GET', '/missing.js')).status, 404);
  assert.equal((await request(srv.base, 'POST', '/')).status, 405);
});

test('path traversal is rejected', async () => {
  for (const p of ['/../server.js', '/..%2fserver.js', '/%2e%2e/server.js', '/sub/..%2f..%2fserver.js', '/..%5cserver.js', '/%00', '/%E0%A4%A']) {
    const r = await request(srv.base, 'GET', p);
    assert.ok([400, 403, 404].includes(r.status), `${p} -> ${r.status}`);
    assert.doesNotMatch(r.body, /RoomHub/, p);
  }
});

test('websocket: create, join, computer seat, start, and a command relayed with the sender seat', async () => {
  const a = await client(srv.base);
  const b = await client(srv.base);
  try {
    a.cmd({ t: 'hello', name: 'Alice' });
    await a.wait((m) => m.t === 'welcome');
    a.cmd({ t: 'create', map: 'winds', public: true });
    const r = await a.room((x) => x.seats[0].you);
    b.cmd({ t: 'hello', name: 'Bob' });
    b.cmd({ t: 'list' });
    const list = await b.wait((m) => m.t === 'rooms');
    assert.ok(list.rooms.some((x) => x.id === r.id));
    b.cmd({ t: 'join', room: r.id });
    await b.room((x) => x.seats[1].you);
    a.cmd({ t: 'seat', seat: 2, kind: 'ai', ai: 'easy', team: 2 });
    a.cmd({ t: 'seat', seat: 3, kind: 'closed' });
    b.cmd({ t: 'seat', seat: 1, team: 1, faction: 'lumen' });
    await a.room((x) => x.seats[1].team === 1 && x.seats[1].faction === 'lumen' && x.seats[2].kind === 'ai' && x.seats[3].kind === 'closed');
    a.cmd({ t: 'start' });
    const sa = await a.wait((m) => m.t === 'start');
    const sb = await b.wait((m) => m.t === 'start');
    assert.equal(sa.seat, 0);
    assert.equal(sb.seat, 1);
    assert.deepEqual(sa.setup, sb.setup);
    assert.deepEqual(
      sa.setup.players.map((p) => [p.name, p.faction, p.team, p.ai]),
      [
        ['Alice', 'forge', 0, null],
        ['Bob', 'lumen', 1, null],
        ['Computer 3 (Easy)', 'forge', 2, 'easy'],
      ],
    );
    assert.equal(sa.turnMs, 100);
    assert.equal(sa.ticksPerTurn, 2);
    const cmd = { t: 'move', ids: [7], x: 512, y: 768, q: false };
    b.cmd({ t: 'cmd', c: cmd });
    const has = (m) => m.t === 'turn' && m.c.some(([s, c]) => s === 1 && c.ids?.[0] === 7);
    const ta = await a.wait(has);
    const tb = await b.wait(has);
    assert.deepEqual(ta, tb);
    assert.deepEqual(ta.c, [[1, cmd]]);
    // turns arrive in order without gaps
    const ns = a.msgs.filter((m) => m.t === 'turn').map((m) => m.n);
    assert.deepEqual(ns, ns.map((_, i) => i));
    const st = JSON.parse((await request(srv.base, 'GET', '/status')).body);
    assert.equal(st.running, 1);
    assert.equal(st.players, 2);
  } finally {
    a.close();
    b.close();
  }
});

test('websocket: a running public game is listed to watch; a closed socket reconnects to its seat with the token', async () => {
  const a = await client(srv.base);
  const w = await client(srv.base);
  let a2;
  try {
    a.cmd({ t: 'hello', name: 'Ann' });
    const { token } = await a.wait((m) => m.t === 'welcome');
    a.cmd({ t: 'create', map: 'duel', public: true });
    const r = await a.room((x) => x.seats[0].you);
    a.cmd({ t: 'seat', seat: 1, kind: 'ai', team: 1 });
    await a.room((x) => x.seats[1].kind === 'ai');
    a.cmd({ t: 'start' });
    await a.wait((m) => m.t === 'start');
    w.cmd({ t: 'hello', name: 'Walt' });
    w.cmd({ t: 'list' });
    const list = await w.wait((m) => m.t === 'rooms' && m.rooms.some((x) => x.id === r.id));
    const row = list.rooms.find((x) => x.id === r.id);
    assert.deepEqual([row.state, row.humans, row.watchers, row.limit], ['running', 1, 0, 3]);
    w.cmd({ t: 'join', room: r.id });
    assert.equal((await w.wait((m) => m.t === 'history')).seat, -1);
    await a.room((x) => x.spectators.length === 1);
    // the connection drops: the seat waits, the watcher sees it
    a.close();
    await w.room((x) => x.seats[0].connected === false);
    assert.equal(w.msgs.find((m) => m.t === 'note').k, 'drop');
    a2 = await client(srv.base);
    a2.cmd({ t: 'hello', name: 'Ann', token });
    const wel = await a2.wait((m) => m.t === 'welcome');
    assert.deepEqual([wel.token, wel.room], [token, r.id]);
    assert.equal((await a2.wait((m) => m.t === 'history')).seat, 0);
    await w.room((x) => x.seats[0].connected === true && x.seats[0].kind === 'human');
    const cmd = { t: 'stop', ids: [3] };
    a2.cmd({ t: 'cmd', c: cmd });
    await w.wait((m) => m.t === 'turn' && m.c.some(([s, c]) => s === 0 && c.t === 'stop'));
  } finally {
    a.close();
    w.close();
    a2?.close();
  }
});

test('RIFT_DATA: a running game survives SIGTERM and a new process; the player reconnects with the token', async (t) => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'rift-data-'));
  t.after(() => fs.rmSync(data, { recursive: true, force: true }));
  let s1 = await startServer({ RIFT_DATA: data });
  let s2;
  t.after(() => s1.stop());
  t.after(() => s2?.stop());
  const a = await client(s1.base);
  let a2;
  t.after(() => a2?.close());
  a.cmd({ t: 'hello', name: 'Ann', sim: 'S1' });
  const { token } = await a.wait((m) => m.t === 'welcome');
  a.cmd({ t: 'create', map: 'duel', public: true });
  const r = await a.room((x) => x.seats[0].you);
  a.cmd({ t: 'seat', seat: 1, kind: 'ai', team: 1 });
  await a.room((x) => x.seats[1].kind === 'ai');
  a.cmd({ t: 'start' });
  await a.wait((m) => m.t === 'start');
  a.cmd({ t: 'cmd', c: { t: 'hold', ids: [4] } });
  await a.wait((m) => m.t === 'turn' && m.n >= 10 && a.msgs.some((x) => x.t === 'turn' && x.c.length));
  assert.equal(fs.statSync(data).mode & 0o777, 0o700);
  assert.deepEqual(fs.readdirSync(data).sort(), [`${r.id}.json`, `${r.id}.log`]);
  assert.equal(fs.statSync(path.join(data, `${r.id}.json`)).mode & 0o777, 0o600);
  const closed = new Promise((res) => a.once('close', (code) => res(code)));
  const exit = await s1.stop();
  assert.deepEqual(exit, { code: 0, signal: null }, 'a clean exit on SIGTERM');
  assert.equal(await closed, 1012, 'closed as a service restart');
  assert.ok(a.msgs.some((m) => m.t === 'note' && m.k === 'restart'), 'the restart note came first');
  assert.doesNotMatch(s1.stderr(), new RegExp(token), 'the token is never logged');
  const last = a.msgs.filter((m) => m.t === 'turn').at(-1).n;
  const sent = a.msgs.filter((m) => m.t === 'turn' && m.c.length).map((m) => [m.n, m.c]);

  s2 = await startServer({ RIFT_DATA: data });
  assert.match(s2.stderr(), /restored 1 running game/);
  a2 = await client(s2.base);
  a2.cmd({ t: 'hello', name: 'Ann', token, sim: 'S1' });
  const wel = await a2.wait((m) => m.t === 'welcome');
  assert.deepEqual([wel.token, wel.room], [token, r.id]);
  const hist = await a2.wait((m) => m.t === 'history');
  assert.equal(hist.seat, 0);
  assert.equal(hist.n, last + 1, 'the same turn: nothing sent before the restart is lost');
  assert.deepEqual(hist.turns, sent);
  // the only human is back: the clock runs again from that turn, and orders still work
  const first = await a2.wait((m) => m.t === 'turn');
  assert.equal(first.n, hist.n);
  a2.cmd({ t: 'cmd', c: { t: 'stop', ids: [3] } });
  await a2.wait((m) => m.t === 'turn' && m.c.some(([s, c]) => s === 0 && c.t === 'stop'));
  // another page version cannot take the seat
  const x = await client(s2.base);
  x.cmd({ t: 'hello', name: 'Ann', token, sim: 'S2' });
  const err = await x.wait((m) => m.t === 'error');
  assert.equal(err.code, 'version');
  x.close();
  const st = JSON.parse((await request(s2.base, 'GET', '/status')).body);
  assert.equal(st.running, 1);
  assert.doesNotMatch(s2.stderr(), new RegExp(token));
});
