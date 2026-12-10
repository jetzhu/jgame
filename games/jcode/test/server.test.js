// Spawns server.js and drives it over HTTP. Needs `npm run build` first (tools/check.sh runs it).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { startServer } from './helpers.js';

let srv;
before(async () => {
  srv = await startServer();
});
after(() => srv.stop());

const get = (p, opts) => fetch(srv.base + p, opts);

function assertIsolated(res) {
  assert.equal(res.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert.equal(res.headers.get('cross-origin-embedder-policy'), 'require-corp');
  assert.equal(res.headers.get('cross-origin-resource-policy'), 'same-origin');
}

test('healthz answers ok', async () => {
  const res = await get('/healthz');
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'ok\n');
});

test('api health reports the version as JSON', async () => {
  const res = await get('/api/health');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.match(body.version, /^\d+\.\d+\.\d+$/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('unknown api routes are JSON 404s', async () => {
  const res = await get('/api/nope');
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: 'not_found' });
});

test('index page is served with cross-origin isolation headers and cache-busted assets', async () => {
  const res = await get('/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.equal(res.headers.get('cache-control'), 'no-cache');
  assertIsolated(res);
  const html = await res.text();
  assert.match(html, /src="app\.js\?v=[0-9a-f]{10}"/, 'relative, hashed app.js (works under /jcode/)');
  assert.match(html, /href="style\.css\?v=[0-9a-f]{10}"/);
  assert.doesNotMatch(html, /__(JS|CSS)_HASH__/);
});

test('bundle and stylesheet are served with isolation headers', async () => {
  for (const [p, type] of [['/app.js', /javascript/], ['/style.css', /text\/css/]]) {
    const res = await get(p);
    assert.equal(res.status, 200, p);
    assert.match(res.headers.get('content-type'), type);
    assertIsolated(res);
  }
});

test('missing files are 404 and still isolated', async () => {
  const res = await get('/nope.js');
  assert.equal(res.status, 404);
  assertIsolated(res);
});

test('path traversal is refused', async () => {
  // "..%2f" survives URL parsing and decodes to "../": the guard must catch it. Sent raw so fetch cannot normalize it.
  const { hostname, port } = new URL(srv.base);
  const reply = await new Promise((resolve, reject) => {
    const sock = net.connect(Number(port), hostname, () => {
      sock.write('GET /..%2fpackage.json HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
    });
    let data = '';
    sock.on('data', (d) => (data += d));
    sock.on('end', () => resolve(data));
    sock.on('error', reject);
  });
  assert.match(reply, /^HTTP\/1\.1 403/);
});

test('only GET and HEAD for static files', async () => {
  assert.equal((await get('/', { method: 'POST' })).status, 405);
  const head = await get('/', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});
