// Browser smoke test: drives headless Chrome over the DevTools protocol (same approach as jcode, no extra deps).
// Not part of `npm test` (CI and deploy must not need Chrome). Run after `npm run build`:
//   npm run e2e                                         # starts server.js on a free port
//   RIFT_URL=https://jgame.duckdns.org/rift_command/ npm run e2e   # against the live site
// Options: CHROME=/path/to/chrome, SHOTS=dir (save screenshots).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sleep, startServer, startChrome } from './cdp.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = process.env.SHOTS || '';

const server = process.env.RIFT_URL ? { base: process.env.RIFT_URL, stop() {} } : await startServer();
const base = server.base;
const chrome = await startChrome();

async function js(expr) {
  const r = await chrome.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`${expr}\n→ ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
  return r.result.value;
}
async function waitFor(expr, ms = 20000, what = expr) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await js(`!!(${expr})`)) return;
    await sleep(100);
  }
  throw new Error(`timed out waiting for: ${what}`);
}
async function open(hash) {
  await chrome.send('Page.navigate', { url: base + hash });
  await sleep(300);
  await waitFor('document.readyState === "complete"');
}
const click = (sel) => js(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) throw new Error("no ${sel}"); b.click(); })()`);
async function shot(name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  const { data } = await chrome.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
}
/** dispatch a real mouse event on the canvas */
async function mouse(type, x, y, button = 'left', extra = {}) {
  await chrome.send('Input.dispatchMouseEvent', { type, x, y, button, clickCount: 1, ...extra });
}
async function key(k) {
  await chrome.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, text: k.length === 1 ? k : undefined });
  await chrome.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k });
}

const results = [];
async function step(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push(['ok', name]);
    console.log(`  ✔ ${name} (${Date.now() - t0} ms)`);
  } catch (e) {
    results.push(['FAIL', name]);
    console.log(`  ✖ ${name}\n    ${e.message}`);
    await shot(`fail-${name.replace(/\W+/g, '-')}`);
  }
}

console.log(`e2e against ${base}`);
await step('home page loads', async () => {
  await open('#debug');
  await waitFor('!document.getElementById("home").hidden');
  await shot('home');
});
await step('skirmish starts and simulates', async () => {
  await click('#btnSkirmish');
  await waitFor('!document.getElementById("skirmish").hidden');
  await click('#skStart');
  await waitFor('window.__rift.S.session && window.__rift.S.session.game.tick > 60', 15000, 'game ticks');
  await waitFor('!document.getElementById("hud").hidden');
});
await step('canvas renders terrain', async () => {
  const lit = await js(`(() => { const c = document.getElementById('game'); const g = c.getContext('2d'); const d = g.getImageData(0, 0, c.width, c.height / 2).data; let n = 0; for (let i = 0; i < d.length; i += 400) if (d[i] + d[i+1] + d[i+2] > 60) n++; return n; })()`);
  if (lit < 50) throw new Error(`canvas looks empty (${lit} lit samples)`);
  await shot('game');
});
await step('command card + build placement via keyboard and mouse', async () => {
  const ok = await js(`(() => {
    const S = window.__rift.S; const g = S.session.game; const ui = S.ui;
    const ids = g.ents.filter(e => e.owner === S.session.seat && e.orders).map(e => e.id);
    ui.setSelection(ids);
    return document.querySelectorAll('#card .cmd:not(.empty)').length;
  })()`);
  if (ok < 5) throw new Error(`command card has ${ok} buttons`);
  await key('b');
  await waitFor('document.querySelectorAll("#card .cmd img").length >= 3', 3000, 'build menu');
  // place a supply structure next to the hub, via a real click on the canvas
  const hub = await js(`(() => { const S = window.__rift.S; const g = S.session.game; const h = g.ents.find(e => e.owner === S.session.seat && e.queue); return S.ui.toScreen(h.x + 5 * 256, h.y + 5 * 256); })()`);
  const supplyKey = await js(`window.__rift.TYPES[window.__rift.S.session.game.players[window.__rift.S.session.seat].faction === 'forge' ? 'f_supply' : window.__rift.S.session.game.players[window.__rift.S.session.seat].faction === 'thorn' ? 't_supply' : 'l_supply'].hotkey`);
  await js(`window.__rift.S.session.game.players[window.__rift.S.session.seat].ore = 500`); // test shortcut: afford it now
  await key(supplyKey.toLowerCase());
  await mouse('mouseMoved', hub[0], hub[1]);
  await sleep(100);
  await mouse('mousePressed', hub[0], hub[1]);
  await mouse('mouseReleased', hub[0], hub[1]);
  await waitFor(`window.__rift.S.session.game.ents.some(e => e.owner === window.__rift.S.session.seat && e.queue && !e.done)`, 15000, 'construction site');
  await shot('building');
});
await step('right click issues a move order', async () => {
  const before = await js(`(() => { const S = window.__rift.S; const g = S.session.game; const w = g.ents.find(e => e.owner === S.session.seat && e.orders); S.ui.setSelection([w.id]); window.__w = w.id; return [w.x, w.y]; })()`);
  const sp = await js(`window.__rift.S.ui.toScreen(${before[0]} + 1024, ${before[1]})`);
  await mouse('mousePressed', sp[0], sp[1], 'right');
  await mouse('mouseReleased', sp[0], sp[1], 'right');
  await waitFor(`(() => { const e = window.__rift.S.session.game.byId.get(window.__w); return e && e.orders[0] && e.orders[0].k === 'move'; })()`, 3000, 'move order');
});
await step('right click on a finished extractor sends a worker to pump flux', async () => {
  // build the extractor on the vent nearest the hub (fast-forwarded), then right-click it on screen
  await js(`(() => { const S = window.__rift.S, g = S.session.game, seat = S.session.seat;
    const ext = Object.keys(window.__rift.TYPES).find(k => { const T = window.__rift.TYPES[k]; return T.faction === g.players[seat].faction && T.tags.includes('extractor'); });
    const hub = g.ents.find(e => e.owner === seat && window.__rift.TYPES[e.t].tags.includes('hub'));
    const vent = g.ents.filter(e => e.t === 'vent' && !e.link).sort((a, b) => Math.hypot(a.x - hub.x, a.y - hub.y) - Math.hypot(b.x - hub.x, b.y - hub.y))[0];
    const ws = g.ents.filter(e => e.owner === seat && e.orders && window.__rift.TYPES[e.t].tags.includes('worker'));
    g.players[seat].ore += 500;
    S.session.send({ t: 'build', ids: [ws[0].id], type: ext, tx: vent.tx, ty: vent.ty });
    S.session.speed = 16; window.__vent = vent.id; window.__w2 = ws[ws.length - 1].id; })()`);
  await waitFor(`(() => { const g = window.__rift.S.session.game, v = g.byId.get(window.__vent), x = v.link && g.byId.get(v.link); return !!(x && x.done); })()`, 30000, 'extractor finished');
  await js(`window.__rift.S.session.speed = 1`);
  const sp = await js(`(() => { const S = window.__rift.S, g = S.session.game, x = g.byId.get(g.byId.get(window.__vent).link);
    S.ui.setSelection([window.__w2]); S.ui.centerOn(x.x, x.y); window.__ext = x.id; return S.ui.toScreen(x.x + 100, x.y + 100); })()`);
  await mouse('mouseMoved', sp[0], sp[1]);
  await sleep(150);
  const cursor = await js(`window.__rift.S.ui.canvas.style.cursor`);
  if (cursor !== 'pointer') throw new Error(`hover cursor over own extractor is '${cursor}'`);
  await mouse('mousePressed', sp[0], sp[1], 'right');
  await mouse('mouseReleased', sp[0], sp[1], 'right');
  await waitFor(`(() => { const e = window.__rift.S.session.game.byId.get(window.__w2); return e && e.orders[0] && e.orders[0].k === 'gather' && e.orders[0].target === window.__ext; })()`, 3000, 'gather order on the extractor');
  await shot('extractor');
});
await step('menu pauses the game', async () => {
  await key('F10');
  await waitFor('!document.getElementById("menu").hidden', 3000);
  const t0 = await js('window.__rift.S.session.game.tick'), a0 = await js('window.__rift.S.ui.animT');
  await sleep(400);
  const t1 = await js('window.__rift.S.session.game.tick'), a1 = await js('window.__rift.S.ui.animT');
  if (t1 !== t0) throw new Error('game did not pause');
  if (a1 !== a0) throw new Error('animations kept running while paused');
  await click('#menuResume');
});
await step('surrender shows the result screen', async () => {
  await js(`window.__rift.S.session.send({ t: 'surrender' })`);
  await waitFor('!document.getElementById("result").hidden', 10000, 'result screen');
  const v = await js('document.getElementById("resVerdict").textContent');
  if (v !== 'DEFEAT') throw new Error(`verdict ${v}`);
  await shot('result');
});
// ---------------------------------------------------------------- tutorial (docs/CAMPAIGN.md 7, 10.2)
const tutTitle = () => js('document.getElementById("tutTitle").textContent');
const waitTitle = (t, ms = 8000) => waitFor(`document.getElementById("tutTitle").textContent === ${JSON.stringify(t)}`, ms, `tutorial step "${t}"`);
await step('tutorial: start from the home screen, the first steps advance the panel', async () => {
  await open('#debug');
  await js('localStorage.removeItem("rift.campaign.battle.v1")');
  await click('#btnCampaign');
  await waitFor('!document.getElementById("campaign").hidden', 3000, 'campaign menu');
  await click('#cmpTutorial');
  await waitFor('!document.getElementById("tutPanel").hidden', 5000, 'tutorial panel');
  await waitTitle('Welcome');
  const t0 = await js('window.__rift.S.session.game.tick');
  await sleep(400);
  if ((await js('window.__rift.S.session.game.tick')) !== t0) throw new Error('step 0 should pause the game');
  await shot('tutorial-welcome');
  await click('#tutContinue');
  await waitTitle('Look around');
  // step 1: pan the view with the arrow keys
  for (const k of ['ArrowDown', 'ArrowRight']) {
    await chrome.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k });
    await sleep(900);
    await chrome.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k });
  }
  await waitTitle('The minimap');
  // step 2: click the minimap away from the yard, then on the yard
  const mmAt = (tx, ty) => js(`(() => { const ui = window.__rift.S.ui, mm = document.getElementById('minimap'), r = mm.getBoundingClientRect(), k = ui.hud.mk;
    return [r.left + (k.ox + ${tx} * k.k) * r.width / mm.width, r.top + (k.oy + ${ty} * k.k) * r.height / mm.height]; })()`);
  for (const [tx, ty] of [[50, 50], [12, 12]]) {
    const [x, y] = await mmAt(tx, ty);
    await mouse('mousePressed', x, y);
    await mouse('mouseReleased', x, y);
    await sleep(300);
  }
  await waitTitle('Select');
  // step 3: click an Engineer on the canvas
  const p = await js(`(() => { const S = window.__rift.S, g = S.session.game; const w = g.ents.find(e => e.owner === 0 && e.t === 'f_worker'); return S.ui.toScreen(w.x, w.y); })()`);
  await mouse('mouseMoved', p[0], p[1]);
  await mouse('mousePressed', p[0], p[1]);
  await mouse('mouseReleased', p[0], p[1]);
  await waitTitle('Select several');
  if (!(await js('document.querySelectorAll("#tutDots i.done").length >= 3'))) throw new Error('progress dots did not advance');
  await shot('tutorial-select');
});
await step('tutorial: save and exit, then resume at the same step', async () => {
  await key('F10');
  await waitFor('!document.getElementById("menu").hidden', 3000);
  const q = await js('document.getElementById("menuQuit").textContent');
  if (q !== 'Save and exit') throw new Error(`quit button reads ${q}`);
  if (!(await js('document.getElementById("menuSurrender").hidden'))) throw new Error('the tutorial offers no Surrender');
  await click('#menuQuit');
  await waitFor('!document.getElementById("home").hidden', 3000, 'home');
  await waitFor('JSON.parse(localStorage.getItem("rift.campaign.battle.v1") || "{}").kind === "tutorial"', 3000, 'saved battle');
  await click('#btnCampaign');
  await waitFor('!document.getElementById("cmpResume").hidden', 3000, 'resume button');
  await click('#cmpResume');
  await waitFor('window.__rift.S.session && !document.getElementById("resumeBar").hidden', 10000, 'resumed, paused');
  await waitTitle('Select several');
  await click('#resumeBtn');
  await waitFor('!window.__rift.S.session.paused', 3000, 'running again');
});
await step('tutorial: at phone size the panel never covers a highlight', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 2, mobile: true });
  await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await open('#debug');
  await js('localStorage.removeItem("rift.campaign.battle.v1")');
  await js('window.__rift.startTutorial()');
  await waitFor('window.__rift.S.tut && window.__rift.S.tut.view', 5000, 'tutorial running');
  const bad = [];
  for (let n = 1; n <= 17; n++) {
    await js(`(() => { const T = window.__rift.S.tut, g = window.__rift.S.session.game; window.__rift.S.session.paused = false;
      T.tut.state.step = ${n}; T.tut.state.mark = { tick: g.tick, target: g.ents.find(e => e.owner === 0 && e.t === 'f_hub').id }; T.evaluate(true); })()`);
    await sleep(450);
    const r = await js(`(() => { const T = window.__rift.S.tut, p = document.getElementById('tutPanel').getBoundingClientRect();
      const hit = (T.rects || []).filter(r => r.left < p.right && r.right > p.left && r.top < p.bottom && r.bottom > p.top);
      return { step: T.tut.step, hits: hit.length, n: (T.rects || []).length }; })()`);
    if (r.hits) bad.push(`step ${r.step}: ${r.hits} of ${r.n} highlights under the panel`);
    if (n === 5) await shot('tutorial-phone');
  }
  await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await chrome.send('Emulation.clearDeviceMetricsOverride');
  await js('window.__rift.S.ui && document.getElementById("menuQuit").click()');
  if (bad.length) throw new Error(bad.join('; '));
});
await step('online: create a room, add a computer, start, simulate in lockstep', async () => {
  await open('#debug');
  await click('#btnOnline');
  await waitFor('document.getElementById("netState").className === "ok"', 8000, 'connected');
  await click('#btnCreate');
  await waitFor('!document.getElementById("lobby").hidden', 5000, 'lobby');
  await js(`(() => { const s = document.querySelector('#lobbySeats .prow:nth-child(2) select[data-k=kind]'); s.value = 'ai'; s.dispatchEvent(new Event('change')); })()`);
  await waitFor(`document.querySelectorAll('#lobbySeats .prow select[data-k=faction]').length >= 2`, 5000, 'AI seat');
  await shot('lobby');
  await click('#btnStart');
  await waitFor('window.__rift.S.session && window.__rift.S.session.online && window.__rift.S.session.game.tick > 40', 10000, 'online ticks');
});
await step('about page renders the unit reference', async () => {
  await open('about.html');
  await waitFor('document.querySelectorAll("#ref table").length === 6', 5000, 'reference tables');
});
await step('no console errors', async () => {
  const errs = chrome.errors.filter((e) => !/favicon/.test(e));
  if (errs.length) throw new Error(errs.slice(0, 5).join('\n'));
});

await chrome.stop();
server.stop();
const failed = results.filter((r) => r[0] !== 'ok').length;
console.log(failed ? `${failed} failed` : 'all e2e steps passed');
process.exit(failed ? 1 : 0);
