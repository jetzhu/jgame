// Rift Command server, behind Caddy at https://jgame.duckdns.org/rift_command/ (prefix stripped).
//
//  - static files from public/
//  - GET /healthz  -> "ok"
//  - GET /status   -> {rooms, running, players, uptime}
//  - WebSocket /ws -> lobby, turn clock and command relay (src/server/rooms.js). The server never simulates.
//
// RIFT_DATA=<dir>: running games are kept there (src/server/store.js) and restored on the next start; SIGTERM (a
// deploy or restart) writes them out and tells the clients first. Unset: games live in memory only (tests, local runs).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { RoomHub } from './src/server/rooms.js';
import { RoomStore } from './src/server/store.js';

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 3103);
const PUBLIC_DIR = path.resolve(process.env.PUBLIC_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), 'public')); // override: tests
const MAX_MSGS_PER_SEC = 60; // all message types; commands have their own, lower limit in RoomHub

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.map': 'application/json',
  '.gz': 'application/gzip',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

// ---------------------------------------------------------------- rooms
const encoded = new WeakMap(); // msg object -> JSON (a turn goes to every member)
function send(ws, msg) {
  if (ws.readyState !== 1) return;
  let s = encoded.get(msg);
  if (s === undefined) {
    s = JSON.stringify(msg);
    encoded.set(msg, s);
  }
  ws.send(s);
}
const log = (...a) => console.error(...a);
let store = null;
if (process.env.RIFT_DATA) {
  try {
    store = new RoomStore(process.env.RIFT_DATA, { log });
  } catch (e) {
    log(`rift: cannot use RIFT_DATA (${e.message}): online games are kept in memory only`);
  }
}
const hub = new RoomHub({ send, log, store });
const ticker = setInterval(() => hub.tick(), 25);

// ---------------------------------------------------------------- http
function serve(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    return res.writeHead(400).end();
  }
  if (urlPath.includes('\0')) return res.writeHead(400).end();
  if (urlPath === '/healthz') return res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok\n');
  if (urlPath === '/status') {
    return res
      .writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      .end(JSON.stringify(hub.stats()));
  }
  if (urlPath.endsWith('/')) urlPath += 'index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, urlPath));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return res.writeHead(403).end();
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
    const ext = path.extname(file);
    res.writeHead(200, {
      'Content-Type': TYPES[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

// ---------------------------------------------------------------- websocket
const server = http.createServer(serve);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8192 });

wss.on('connection', (ws) => {
  ws.alive = true;
  ws.winStart = 0;
  ws.winCount = 0;
  hub.connect(ws);
  ws.on('pong', () => (ws.alive = true));
  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    const now = Date.now();
    if (now - ws.winStart >= 1000) {
      ws.winStart = now;
      ws.winCount = 0;
    }
    if (++ws.winCount > MAX_MSGS_PER_SEC) return; // flood: dropped
    let msg;
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }
    hub.message(ws, msg);
  });
  ws.on('close', () => hub.disconnect(ws));
  ws.on('error', () => {});
});

// Liveness: a socket that misses a ping round is terminated (its close event frees or holds the seat).
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) {
      ws.terminate();
      continue;
    }
    ws.alive = false;
    ws.ping();
  }
}, 30000).unref();

// SIGTERM (systemd stop/restart, a deploy) and Ctrl-C: keep the running games, tell everyone, close and exit.
let stopping = false;
function shutdown(sig) {
  if (stopping) return;
  stopping = true;
  clearInterval(ticker);
  hub.shutdown(); // writes the rooms and sends {t:'note', k:'restart'}
  for (const ws of wss.clients) ws.close(1012, 'server restart'); // after the note, which is already queued
  server.close();
  log(`rift: ${sig}, stopping`);
  setTimeout(() => process.exit(0), 300); // the close frames go out; a dead socket does not hold us up
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

server.listen(PORT, HOST, () => console.log(`rift command on http://${HOST}:${server.address().port}`));
