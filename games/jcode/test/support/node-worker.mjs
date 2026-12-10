// Node worker thread running the same session code as the browser worker (src/worker/core.js).
import { parentPort } from 'node:worker_threads';
import fs from 'node:fs';
import { loadPyodide } from 'pyodide';
import { createSession } from '../../src/worker/core.js';

const harnessSource = fs.readFileSync(new URL('../../src/worker/harness.py', import.meta.url), 'utf8');
const session = createSession({ loadPyodide, harnessSource, post: (m) => parentPort.postMessage(m) });
parentPort.on('message', (m) => session.handle(m));
