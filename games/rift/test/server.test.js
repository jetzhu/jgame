// server.js over real HTTP and WebSocket: spawned on port 0 with a fixture public/ folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const dir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function startServer() {
  const proc = spawn(process.execPath, ['server.js'], {
    cwd: dir,
    env: { ...process.env, HOST: '127.0.0.1', PORT: '0', PUBLIC_DIR: path.join(dir, 'test', 'fixtures', 'public') },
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
  return { base, stop: () => proc.kill() };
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
    await a.room((x) => x.seats[1].team === 1 && x.seats[2].kind === 'ai' && x.seats[3].kind === 'closed');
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
