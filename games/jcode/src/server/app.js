// HTTP app: static files from public/, health endpoints, the JSON API (api.js), and the shared response headers.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApi } from './api.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const PUBLIC_DIR = path.join(ROOT, 'public');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.wasm': 'application/wasm',
  '.zip': 'application/zip',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json',
};

// Cross-origin isolation: Pyodide needs SharedArrayBuffer for the Stop button, timeouts and input().
// The headers are set here, not in Caddy, so local runs and tests behave exactly like production.
export const ISOLATION_HEADERS = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...ISOLATION_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', ...headers });
  res.end(body);
}

function sendJson(res, status, obj) {
  send(res, status, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
}

function serveStatic(req, res, urlPath) {
  if (urlPath.endsWith('/')) urlPath += 'index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, urlPath));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, 'Forbidden');
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not found');
    const ext = path.extname(file);
    res.writeHead(200, {
      ...ISOLATION_HEADERS,
      'Content-Type': TYPES[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      // HTML is revalidated so a deploy shows up at once; assets carry ?v=<hash> cache-busters;
      // Pyodide (about 12 MB) sits under a versioned path, so it can be cached for good.
      'Cache-Control':
        ext === '.html' ? 'no-cache' : urlPath.startsWith('/vendor/pyodide-') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

/** opts: {store, tutor, mailer, weeklyMail, base} — without a store (no database) the API answers 503. */
export function createApp({ store = null, tutor = null, mailer = null, weeklyMail = null, base = '' } = {}) {
  const api = store ? createApi({ store, tutor, mailer, weeklyMail, base }) : null;
  return http.createServer(async (req, res) => {
    let urlPath;
    try {
      urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    } catch {
      return send(res, 400, 'Bad request');
    }
    if (urlPath === '/healthz') return send(res, 200, 'ok\n', { 'Cache-Control': 'no-store' });
    if (urlPath.startsWith('/api/')) {
      if (urlPath === '/api/health' && req.method === 'GET') return sendJson(res, 200, { ok: true, version: VERSION, db: !!store });
      if (api && (await api(req, res, urlPath, sendJson))) return;
      return sendJson(res, api ? 404 : 503, { error: api ? 'not_found' : 'no_database' });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    serveStatic(req, res, urlPath);
  });
}
