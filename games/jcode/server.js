// jcode server, behind Caddy at https://jgame.duckdns.org/jcode/ (prefix stripped by handle_path).
// Learner code never runs here: Python runs in the browser (Pyodide in a Web Worker).
// This serves public/, /healthz and (later) the /api/* routes.
import { createApp } from './src/server/app.js';

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 3102);

const server = createApp();
server.listen(PORT, HOST, () => console.log(`jcode on http://${HOST}:${server.address().port}`));

for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => server.close(() => process.exit(0)));
