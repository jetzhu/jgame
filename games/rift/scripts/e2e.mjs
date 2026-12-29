// Browser smoke test: drives headless Chrome over the DevTools protocol (same approach as jcode, no extra deps).
// Not part of `npm test` (CI and deploy must not need Chrome). Run after `npm run build`:
//   npm run e2e                                         # starts server.js on a free port
//   RIFT_URL=https://jgame.duckdns.org/rift_command/ npm run e2e   # against the live site
// Options: CHROME=/path/to/chrome, SHOTS=dir (save screenshots).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sleep, startServer, startChrome } from './cdp.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = process.env.SHOTS || '';

// our own server keeps its online games in a temp RIFT_DATA, so a step can restart it like a deploy does
const DATA = process.env.RIFT_URL ? '' : fs.mkdtempSync(path.join(os.tmpdir(), 'rift-e2e-data-'));
// the end of the run awaits server.stop() before exiting, so the server is no longer writing here (retries cover a
// last write racing the exit on an early failure)
if (DATA) process.on('exit', () => { try { fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch { /* a temp folder */ } });
let server = process.env.RIFT_URL ? { base: process.env.RIFT_URL, stop() {} } : await startServer({ env: { RIFT_DATA: DATA } });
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
/** open(hash) as a new page load: a navigation that changes only the hash does not reload the page or rerun main.js */
async function reopen(hash) {
  await chrome.send('Page.navigate', { url: 'about:blank' });
  await waitFor(`location.href === 'about:blank'`, 5000, 'about:blank');
  await open(hash);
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
/** Thrown by a step that cannot run in this setup (e.g. it restarts its own server, but RIFT_URL is set). */
class Skip extends Error {}
async function step(name, fn) {
  // ONLY=<regex> runs the matching steps (and the home page) while working on them
  if (process.env.ONLY && name !== 'home page loads' && !new RegExp(process.env.ONLY).test(name)) return;
  const t0 = Date.now();
  try {
    await fn();
    results.push(['ok', name]);
    console.log(`  ✔ ${name} (${Date.now() - t0} ms)`);
  } catch (e) {
    if (e instanceof Skip) {
      results.push(['skip', name]);
      console.log(`  - ${name} (skipped: ${e.message})`);
      return;
    }
    results.push(['FAIL', name]);
    console.log(`  ✖ ${name}\n    ${e.message}`);
    await shot(`fail-${name.replace(/\W+/g, '-').slice(0, 120)}`); // a long step name must stay a legal file name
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
  // four tiles away on bare ground (a right click on the Command Yard would mean something else)
  const sp = await js(`(() => { const ui = window.__rift.S.ui; for (const [dx, dy] of [[1024, 0], [0, 1024], [-1024, 0], [0, -1024], [1024, 1024]]) {
    const [x, y] = ui.toScreen(${before[0]} + dx, ${before[1]} + dy); if (!ui.pick(x, y) && document.elementFromPoint(x, y) && document.elementFromPoint(x, y).id === 'game') return [x, y]; }
    return ui.toScreen(${before[0]} + 1024, ${before[1]}); })()`);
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
await step('range rings: a selected rifle squad, a worker (none), an enemy, a tower placement ghost', async () => {
  const S = 'window.__rift.S';
  await js(`(() => { const S = window.__rift.S, s = S.session, g = s.game, me = s.seat, en = g.players.findIndex((p, i) => i !== me);
    const hub = g.ents.find(e => e.owner === me && window.__rift.TYPES[e.t].tags.includes('hub'));
    s.system({ t: 'spawn', seat: me, type: 'f_rifle', n: 3, tx: hub.tx + 6, ty: hub.ty + 5 });
    s.system({ t: 'spawn', seat: en, type: 't_spitter', n: 1, tx: hub.tx + 9, ty: hub.ty + 2 });
    s.tick(); s.paused = true; S.ui.centerOn(hub.x + 1536, hub.y + 1024); window.__hub = hub.id; })()`);
  await waitFor(`${S}.session.game.ents.filter(e => !e.dead && e.t === 'f_rifle').length >= 3`, 3000, 'riflemen');
  const stat = async (sel) => { await js(`(() => { const S = window.__rift.S; S.ui.place = null; S.ui.setSelection(${sel}); })()`); await sleep(250); return js(`JSON.stringify(${S}.ui.renderer.rangeStat)`).then(JSON.parse); };
  // rangeStat.keys: rings per outline group ('own:<reach>', 'enemy:<reach>', 'sight', 'ghost', ...)
  const weapon = (st) => Object.entries(st.keys).filter(([k]) => k !== 'sight').reduce((n, [, v]) => n + v, 0);
  const sq = await stat(`S.session.game.ents.filter(e => !e.dead && e.t === 'f_rifle' && e.owner === S.session.seat).map(e => e.id)`);
  const own = Object.entries(sq.keys).filter(([k]) => k.startsWith('own:'));
  if (own.length !== 1 || own[0][1] < 3 || sq.arcs < 1) throw new Error('rifle squad rings: ' + JSON.stringify(sq));
  if (!(sq.keys.sight >= 3)) throw new Error('no sight ring for the selected squad: ' + JSON.stringify(sq));
  await shot('ranges-squad');
  const wk = await stat(`[S.session.game.ents.find(e => !e.dead && e.owner === S.session.seat && window.__rift.TYPES[e.t].tags.includes('worker')).id]`);
  if (weapon(wk) !== 0) throw new Error('a worker (melee) got a range ring: ' + JSON.stringify(wk));
  if (wk.keys.sight !== 1) throw new Error('a worker has a sight ring: ' + JSON.stringify(wk));
  const en = await stat(`S.session.game.ents.filter(e => !e.dead && e.t === 't_spitter').map(e => e.id)`);
  if (weapon(en) !== 1 || !Object.keys(en.keys).some((k) => k.startsWith('enemy:'))) throw new Error('enemy Spitter ring: ' + JSON.stringify(en));
  const gh = await js(`(async () => { const S = window.__rift.S, h = S.session.game.byId.get(window.__hub); S.ui.setSelection([]);
    S.ui.place = { type: 'f_turret', tx: h.tx - 3, ty: h.ty + 5, ok: true }; await new Promise(r => setTimeout(r, 250));
    const st = S.ui.renderer.rangeStat; S.ui.place = null; S.session.paused = false; return JSON.stringify(st); })()`).then(JSON.parse);
  if (gh.keys.ghost !== 1) throw new Error('turret ghost ring: ' + JSON.stringify(gh));
});
await step('range rings: hover an enemy tower (live and remembered in fog), Alt and the Rings toggle, placement near an enemy tower, the menu settings', async () => {
  const S = 'window.__rift.S';
  const keys = async () => { await sleep(260); return js(`JSON.stringify(${S}.ui.renderer.rangeStat.keys)`).then(JSON.parse); };
  // an enemy tower 11 tiles right of our main base (seen by a Rifleman beside it), an own one to its left, and a
  // second enemy tower far off in the fog that we "remember" (an entry in the vision's memory)
  const info = JSON.parse(await js(`(() => { const R = window.__rift, S = R.S, s = S.session, g = s.game, me = s.seat, en = g.players.findIndex((p, i) => i !== me);
    s.paused = true; S.ui.setSelection([]); S.ui.place = null; S.ui.setMode(null);
    const hub = g.ents.find(e => e.owner === me && R.TYPES[e.t].tags.includes('hub'));
    const foe = R.simTest.spawnBuilding(g, 'f_turret', en, hub.tx + 13, hub.ty + 1, true);
    const mine = R.simTest.spawnBuilding(g, 'f_turret', me, hub.tx - 3, hub.ty + 1, true);
    s.system({ t: 'spawn', seat: me, type: R.TYPES[g.players[me].faction === 'forge' ? 'f_rifle' : g.players[me].faction === 'thorn' ? 't_spitter' : 'l_lancer'].id, n: 1, tx: hub.tx + 10, ty: hub.ty + 2 });
    s.tick();
    const far = g.ents.filter(e => !e.dead && e.owner === en && R.TYPES[e.t].tags.includes('hub'))[0];
    const fog = R.simTest.spawnBuilding(g, 'f_turret', en, far.tx - 4, far.ty, true);
    S.ui.vision.update(g);
    S.ui.vision.memory.set(fog.id, { t: fog.t, x: fog.x, y: fog.y, owner: en });
    S.ui.centerOn(foe.x - 5 * 256, foe.y);
    window.__rr = { foe: foe.id, mine: mine.id, fog: fog.id };
    return JSON.stringify({ foe: [foe.x, foe.y], fog: [fog.x, fog.y], seen: S.ui.vision.visibleAt(foe.x, foe.y), fogSeen: S.ui.vision.visibleAt(fog.x, fog.y) }); })()`));
  if (!info.seen || info.fogSeen) throw new Error('set-up: ' + JSON.stringify(info));
  const scr = (w) => js(`JSON.stringify(${S}.ui.toScreen(${w[0]}, ${w[1]}))`).then(JSON.parse);
  // 1. hover: the mouse over the enemy tower shows its ring
  let p = await scr(info.foe);
  await mouse('mouseMoved', p[0], p[1], 'none');
  let k = await keys();
  if (k['hover:enemy'] !== 1) throw new Error('hovering the enemy tower: ' + JSON.stringify(k));
  await shot('ranges-hover');
  // 2. Alt: every known tower (ours and the enemy one in view); the remembered one is off screen
  await chrome.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Alt', code: 'AltLeft', windowsVirtualKeyCode: 18, modifiers: 1 });
  k = await keys();
  if (!(k['alt:own'] >= 1) || !((k['alt:enemy'] || 0) + (k['hover:enemy'] || 0) >= 1)) throw new Error('Alt held: ' + JSON.stringify(k));
  await shot('ranges-alt');
  await chrome.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Alt', code: 'AltLeft', windowsVirtualKeyCode: 18 });
  k = await keys();
  if (Object.keys(k).some((x) => x.startsWith('alt:'))) throw new Error('Alt released, rings stay: ' + JSON.stringify(k));
  // the rail's Rings toggle does the same (the touch UI has no Alt)
  await click('#ringsBtn');
  k = await keys();
  const lit = await js(`document.getElementById('ringsBtn').classList.contains('on')`);
  await click('#ringsBtn');
  if (!(k['alt:own'] >= 1) || !lit) throw new Error('Rings toggle: ' + JSON.stringify({ k, lit }));
  // touch has no hover: the info card held open on the enemy tower shows its ring
  await js(`(() => { const S = window.__rift.S; S.ui.mouse.in = false; S.ui.hud.inspect(S.session.game.byId.get(window.__rr.foe), 600, 300); })()`);
  k = await keys();
  await js(`${S}.ui.hud.hideInspect()`);
  if (k['hover:enemy'] !== 1) throw new Error('info card on the enemy tower: ' + JSON.stringify(k));
  // 3. hover a tower remembered in the fog: its ring where it was last seen
  await js(`${S}.ui.centerOn(${info.fog[0]}, ${info.fog[1]})`);
  await sleep(100);
  p = await scr(info.fog);
  await mouse('mouseMoved', p[0], p[1], 'none');
  k = await keys();
  if (k['hover:enemy:m'] !== 1) throw new Error('hovering a remembered enemy tower: ' + JSON.stringify(k));
  await shot('ranges-hover-fog');
  // 4. placing a supply structure: inside the enemy tower's reach the known enemy rings show and the ghost turns orange
  const sup = await js(`${S}.session.game.players[${S}.session.seat].faction[0] + '_supply'`);
  const spot = await js(`(() => { const S = window.__rift.S, g = S.session.game, f = g.byId.get(window.__rr.foe), hub = g.ents.find(e => e.owner === S.session.seat && window.__rift.TYPES[e.t].tags.includes('hub'));
    const ok = (tx, ty) => S.ui.ghostAtTile('${sup}', tx, ty).ok && !S.ui.reserved('${sup}', tx, ty);
    let inside = null, outside = null;
    for (let d = 3; d <= 6 && !inside; d++) for (let dy = -2; dy <= 2 && !inside; dy++) if (ok(f.tx - d, f.ty + dy)) inside = [f.tx - d, f.ty + dy];
    for (let dy = -6; dy <= 8 && !outside; dy++) for (let dx = -6; dx <= 2 && !outside; dx++) { const tx = hub.tx + dx, ty = hub.ty + dy; if (Math.abs(tx - f.tx) > 11 && ok(tx, ty)) outside = [tx, ty]; }
    return JSON.stringify({ inside, outside }); })()`).then(JSON.parse);
  if (!spot.inside || !spot.outside) throw new Error('no free spots: ' + JSON.stringify(spot));
  await js(`(() => { const S = window.__rift.S, f = S.session.game.byId.get(window.__rr.foe); S.ui.centerOn(f.x - 4 * 256, f.y); S.ui.place = { type: '${sup}', tx: ${spot.inside[0]}, ty: ${spot.inside[1]}, ok: true }; })()`);
  await mouse('mouseMoved', 5, 300, 'none');
  k = await keys();
  let g = await js(`JSON.stringify(${S}.ui.renderer.ghostStat)`).then(JSON.parse);
  if (!(k.threat >= 1) || !g || !g.danger) throw new Error('placing inside the enemy tower ring: ' + JSON.stringify({ k, g }));
  await shot('ranges-place-danger');
  await js(`${S}.ui.place = { type: '${sup}', tx: ${spot.outside[0]}, ty: ${spot.outside[1]}, ok: true }`);
  await sleep(260);
  g = await js(`JSON.stringify(${S}.ui.renderer.ghostStat)`).then(JSON.parse);
  if (!g || g.danger) throw new Error('placing outside every enemy ring is not orange: ' + JSON.stringify(g));
  await js(`${S}.ui.place = null`);
  // 5. the menu: Range rings Off hides every ring but sight, Sight rings Off the sight ring; both are stored
  await js(`${S}.ui.setSelection(${S}.session.game.ents.filter(e => !e.dead && e.owner === ${S}.session.seat && e.t === 'f_rifle').map(e => e.id))`);
  await js(`${S}.ui.opts.onMenu()`);
  await shot('ranges-menu');
  await click('#ringRow button[data-rings=off]');
  await click('#sightRow button[data-sight=off]');
  const stored = await js(`localStorage.getItem('rift.rings.v1')`);
  const pressed = await js(`document.querySelector('#ringRow button[data-rings="off"]').classList.contains('on')`);
  await click('#menuResume');
  await js(`${S}.session.paused = true`);
  await js(`${S}.ui.toggleRingsAll()`);
  k = await keys();
  await js(`${S}.ui.toggleRingsAll()`);
  if (Object.keys(k).length) throw new Error('rings with the setting Off: ' + JSON.stringify(k));
  if (!pressed || JSON.parse(stored || '{}').rings !== 'off' || JSON.parse(stored).sight !== false) throw new Error('setting not stored: ' + stored);
  await js(`${S}.ui.setRingPrefs({ rings: 'sel', sight: true })`);
  k = await keys();
  if (!(k.sight >= 1) || !Object.keys(k).some((x) => x.startsWith('own:'))) throw new Error('Selection only: ' + JSON.stringify(k));
  await js(`${S}.ui.setRingPrefs({ rings: 'all', sight: true }); localStorage.removeItem('rift.rings.v1'); ${S}.ui.setSelection([]); ${S}.session.paused = false;`);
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
  if (!q.startsWith('Save and exit')) throw new Error(`quit button reads ${q}`);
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
// ---------------------------------------------------------------- campaign (docs/CAMPAIGN.md 4.2, 5.6, 8)
const visible = (id) => `!document.getElementById(${JSON.stringify(id)}).hidden`;
const C = 'window.__riftCampaign';
/** Tap a system on the star map (a real pointer event on the canvas) and press the card's launch button. */
async function openCard(sys) {
  await waitFor('window.__riftStarmap && window.__riftStarmap.positions()[' + JSON.stringify(sys) + ']', 3000, 'star map positions');
  await js('window.__riftStarmap.skip()');
  const [x, y] = await js(`window.__riftStarmap.positions()[${JSON.stringify(sys)}]`);
  await mouse('mousePressed', x, y);
  await mouse('mouseReleased', x, y);
  await waitFor('document.querySelector("#starmapRoot [data-act=commit]:not([disabled])")', 3000, `target card of ${sys}`);
}
async function launchFromCard(sys) {
  await openCard(sys);
  await click('#starmapRoot [data-act=commit]');
  await waitFor(visible('briefing'), 3000, 'briefing');
  if (!(await js('document.querySelectorAll("#brfLines .sayline").length >= 2'))) throw new Error('briefing has no speaker lines');
  await click('#brfBegin');
  await waitFor(`window.__rift.S.cmpBattle && window.__rift.S.session && window.__rift.S.session.game.tick > 20`, 10000, 'campaign battle running');
}
await step('campaign: new campaign on Easy, skip the tutorial, the star map shows the first report', async () => {
  await open('#debug');
  await js('localStorage.removeItem("rift.campaign.v1"); localStorage.removeItem("rift.campaign.battle.v1")');
  await open('#debug');
  await click('#btnCampaign');
  await waitFor(visible('campaign'), 3000, 'campaign menu');
  if (!(await js('document.getElementById("cmpLevelRow").hidden'))) throw new Error('a difficulty row without a campaign');
  await click('#cmpNew');
  // the difficulty (docs/CAMPAIGN.md 4.18): three levels, Standard picked by default
  await waitFor(visible('cmpnew'), 3000, 'new campaign card');
  const lv = await js('[...document.querySelectorAll("#newLevels button")].map(b => b.dataset.level + (b.classList.contains("primary") ? "*" : ""))');
  if (lv.join() !== 'easy,standard*,hard') throw new Error(`levels ${lv}`);
  if (!(await js('[...document.querySelectorAll("#newLevels button")].every(b => b.getBoundingClientRect().height >= 44)'))) throw new Error('a level button below 44 px');
  await shot('campaign-level');
  await click('#newLevels [data-level=easy]');
  await waitFor(visible('actcard'), 3000, 'opening card');
  if ((await js(`${C}.state.level`)) !== 'easy') throw new Error('the campaign is not on Easy');
  await click('#actContinue');
  await waitFor('!document.getElementById("tutPanel").hidden', 5000, 'tutorial panel');
  await click('#tutSkipAll');
  await waitFor(visible('tutConfirm'), 2000, 'skip confirmation');
  await click('#tutYes');
  await waitFor(visible('starmap'), 5000, 'star map');
  const st = await js(`(() => { const s = ${C}.state; return { turn: s.turn, phase: s.phase, beat: s.report && s.report.beat && s.report.beat.id }; })()`);
  if (st.turn !== 1 || st.phase !== 'report' || st.beat !== 'kettle') throw new Error(`after the tutorial: ${JSON.stringify(st)}`);
  await waitFor('document.querySelector("#starmapRoot .sm-report:not([hidden]) .sayline")', 3000, 'situation report panel');
  if (!(await js('/pump galleries/.test(document.querySelector("#starmapRoot .sm-report").textContent)'))) throw new Error('the skipped tutorial\'s clues are missing');
  await shot('campaign-starmap');
  await click('#starmapRoot [data-act=orders]');
  await waitFor(`${C}.state.phase === 'orders'`, 2000, 'phase orders after the Orders button');
  // the level is on the star map's orders panel
  await waitFor('document.querySelector("#starmapRoot .sm-level[data-level=easy]")', 2000, 'difficulty on the star map');
  const t = await js('document.querySelector("#starmapRoot .sm-level").textContent');
  if (!/Difficulty: Easy/.test(t)) throw new Error(`star map level: ${t}`);
  await shot('campaign-orders-easy');
  // "Change in Menu" opens the campaign menu (the level row live between battles); its Back returns to the map
  await click('#starmapRoot .sm-level [data-act=menu]');
  await waitFor(visible('campaign'), 3000, 'campaign menu from the star map');
  const row = await js('[...document.querySelectorAll("#cmpLevel button")].map(b => b.dataset.level + (b.classList.contains("on") ? "*" : "") + (b.disabled ? "-" : ""))');
  if (row.join() !== 'easy*,standard,hard') throw new Error(`difficulty row between battles: ${row}`);
  await click('#campaign [data-back]');
  await waitFor(visible('starmap'), 3000, 'back on the star map');
  if ((await js(`${C}.state.phase`)) !== 'orders') throw new Error('not back on the orders');
  await waitFor('document.querySelector("#starmapRoot .sm-level[data-level=easy]")', 2000, 'orders panel again');
});
await step('campaign: open a target card, launch, force a win, debrief, enemy phase, next report', async () => {
  await openCard('tallow');
  await click('#starmapRoot [data-act=why]');
  const why = await js('document.querySelector("#starmapRoot .sm-whybox").textContent');
  if (!/Easy: 25% less ore/.test(why) || !/Easy: workers trained automatically/.test(why)) throw new Error(`Why? rows: ${why}`);
  await shot('campaign-card-easy');
  await click('#starmapRoot [data-act=close]');
  await launchFromCard('tallow');
  const sp = await js('window.__rift.S.session.speed');
  if (sp !== 0.75) throw new Error(`an Easy battle starts at speed ${sp}`);
  if ((await js('window.__rift.S.session.game.players[0].autoW')) !== 18) throw new Error('no automatic workers on Easy');
  await shot('campaign-battle');
  await js(`${C}.winBattle()`);
  await waitFor(visible('debrief'), 5000, 'debrief');
  const v = await js('document.getElementById("dbfVerdict").textContent');
  if (v !== 'VICTORY') throw new Error(`verdict ${v}`);
  if (!(await js('[...document.querySelectorAll("#dbfResults li")].some(li => /Tallow Drift is yours/.test(li.textContent))'))) throw new Error('no result line');
  if (await js('localStorage.getItem("rift.campaign.battle.v1")')) throw new Error('the battle entry outlived the battle');
  await shot('campaign-debrief');
  await click('#dbfContinue');
  await waitFor(visible('starmap'), 5000, 'star map after the enemy phase');
  const st = await js(`(() => { const s = ${C}.state; return { turn: s.turn, phase: s.phase, owner: s.sys.tallow.owner, beat: s.report && s.report.beat }; })()`);
  if (st.turn !== 2 || st.phase !== 'report' || st.owner !== 'P' || st.beat !== 'wren_call') throw new Error(`turn 2: ${JSON.stringify(st)}`);
  await js('window.__riftStarmap.skip()'); // the enemy phase animation: a tap skips to the end (8.3)
  await waitFor('document.querySelector("#starmapRoot .sm-report:not([hidden])")', 3000, 'turn 2 report panel');
  await shot('campaign-report-2');
  await click('#starmapRoot [data-act=orders]');
});
await step('campaign: Save and exit during a battle, Continue resumes it paused', async () => {
  await launchFromCard('cinder');
  await sleep(600);
  await key('F10');
  await waitFor(visible('menu'), 3000, 'pause menu');
  const labels = await js('[document.getElementById("menuSurrender").textContent, document.getElementById("menuQuit").textContent]');
  if (!labels[0].startsWith('Withdraw') || !labels[1].startsWith('Save and exit')) throw new Error(`menu reads ${labels.join(' / ')}`);
  const tick = await js('window.__rift.S.session.game.tick');
  await click('#menuQuit');
  await waitFor(visible('campaign'), 3000, 'campaign menu');
  // the menu shows the level (4.18), locked while a battle is in progress
  const row = await js('[...document.querySelectorAll("#cmpLevel button")].map(b => b.dataset.level + (b.classList.contains("on") ? "*" : "") + (b.disabled ? "-" : ""))');
  if (row.join() !== 'easy*-,standard-,hard-') throw new Error(`difficulty row during a battle: ${row}`);
  await shot('campaign-menu-easy');
  await waitFor('JSON.parse(localStorage.getItem("rift.campaign.battle.v1") || "{}").kind === "campaign"', 3000, 'saved battle');
  await click('#cmpContinue');
  await waitFor('window.__rift.S.session && !document.getElementById("resumeBar").hidden', 10000, 'resumed, paused');
  const t2 = await js('window.__rift.S.session.game.tick');
  if (t2 !== tick) throw new Error(`resumed at tick ${t2}, saved at ${tick}`);
  if (!(await js('window.__rift.S.session.paused'))) throw new Error('a resumed battle starts paused');
  await click('#resumeBtn');
  await waitFor(`window.__rift.S.session.game.tick > ${tick + 10}`, 5000, 'running again');
});
await step('campaign: Withdraw concedes the battle and shows a defeat debrief', async () => {
  await key('F10');
  await waitFor(visible('menu'), 3000, 'pause menu');
  await click('#menuSurrender');
  // the result is saved the moment the battle is decided, before the debrief (4.16, 5.6): no reload or Save and
  // exit in the pause before the debrief can bring the battle back
  await waitFor('JSON.parse(localStorage.getItem("rift.campaign.v1") || "{}").phase === "debrief" && !localStorage.getItem("rift.campaign.battle.v1")', 1500, 'result saved at once');
  if (await js(visible('debrief'))) throw new Error('the debrief came too early for this check');
  await key('F10');
  await waitFor(visible('menu'), 3000, 'pause menu after the battle is decided');
  const m = await js('[document.getElementById("menuSurrender").hidden, document.getElementById("menuQuit").textContent]');
  if (!m[0] || /Save and exit/.test(m[1])) throw new Error(`a decided battle still offers ${JSON.stringify(m)}`);
  await click('#menuQuit');
  await waitFor(visible('debrief'), 10000, 'debrief');
  const v = await js('document.getElementById("dbfVerdict").textContent');
  if (v !== 'DEFEAT') throw new Error(`verdict ${v}`);
  const rec = await js(`(() => { const s = ${C}.state; return { defeats: s.record.defeats, streak: s.record.streak, phase: s.phase }; })()`);
  if (rec.defeats !== 1 || rec.streak !== 0 || rec.phase !== 'debrief') throw new Error(`record ${JSON.stringify(rec)}`);
  await click('#dbfContinue');
  await waitFor(`${visible('starmap')} && ${C}.state.turn === 3`, 5000, 'turn 3');
});
await step('campaign: win through to the decision and the epilogue (act card, relay choice, the end)', async () => {
  const prefer = ['cinder', 'brink', 'rootfall', 'deepbriar', 'sunder', 'pale', 'wren', 'narrows', 'gate'];
  const seen = new Set();
  for (let n = 0; n < 14; n++) {
    const op = await js(`(() => { const ops = ${C}.ops(); const p = ${JSON.stringify(prefer)};
      for (const id of p) { const o = ops.find(o => o.sys === id && (o.op === 'assault' || o.op === 'relieve')); if (o) return o; }
      return ops.find(o => o.op === 'defend') || ops.find(o => o.op === 'assault'); })()`);
    await js(`${C}.order(${JSON.stringify({ op: op.op, sys: op.sys })})`);
    await waitFor(visible('briefing'), 3000, `briefing ${op.sys}`);
    await click('#brfBegin');
    await waitFor('window.__rift.S.cmpBattle && window.__rift.S.session', 10000, `battle ${op.sys}`);
    await sleep(200);
    await js(`${C}.winBattle()`);
    let scr = '';
    for (let i = 0; i < 20; i++) {
      await sleep(120);
      scr = await js(`['debrief', 'actcard', 'relay', 'decision', 'epilogue', 'starmap'].find(id => !document.getElementById(id).hidden) || ''`);
      seen.add(scr);
      if (scr === 'starmap' || scr === 'decision') break;
      if (scr === 'debrief' && (await js(`${C}.state.phase`)) === 'decision' && !seen.has('finale-reload')) {
        // a reload on the finale's debrief draws the debrief again; its Continue still leads to the decision (8.1)
        seen.add('finale-reload');
        await js('window.__beforeReload = 1; setTimeout(() => location.reload(), 0)');
        await sleep(400);
        // the old page answers the wait until the new one replaces it: wait for a page without the marker
        await waitFor('!window.__beforeReload && document.readyState === "complete" && window.__riftCampaign && document.getElementById("btnCampaign")', 8000, 'reloaded');
        await click('#btnCampaign');
        await waitFor(visible('campaign'), 3000, 'campaign menu');
        await click('#cmpContinue');
        await waitFor(visible('debrief'), 3000, 'the finale debrief again after a reload');
        if (!/Deepbriar/.test(await js('document.getElementById("dbfTitle").textContent'))) throw new Error('not the Deepbriar debrief');
        continue;
      }
      if (scr === 'debrief') await click('#dbfContinue');
      else if (scr === 'actcard') { await shot(`campaign-act-${n}`); await click('#actContinue'); }
      else if (scr === 'relay') {
        if (await js(visible('relayNext'))) await click('#relayNext');
        else { await shot('campaign-relay'); await click('#relayChoices [data-relay=shut]'); }
      }
    }
    if (scr === 'decision') break;
  }
  for (const s of ['actcard', 'relay', 'decision', 'finale-reload']) if (!seen.has(s)) throw new Error(`never saw the ${s} screen (saw ${[...seen].join(', ')})`);
  await shot('campaign-decision');
  if (!(await js('document.querySelector("#decChoices [data-ending=closing]").disabled'))) throw new Error('The Closing needs the Pact');
  await click('#decChoices [data-ending=watch]');
  await waitFor(visible('epilogue'), 3000, 'epilogue');
  for (let i = 0; i < 6 && (await js(visible('epiNext'))); i++) await click('#epiNext');
  await waitFor(visible('epiEnd'), 2000, 'closing card and record');
  if (!(await js('/Gold|Silver|Bronze/.test(document.getElementById("epiMedal").textContent)'))) throw new Error('no medal');
  if ((await js(`${C}.state.phase`)) !== 'done') throw new Error('phase is not done');
  // Chapter 1's record for Chapter 2 (docs/CHAPTER2.md 11.2): written at the decision, the chapter played last noted
  const prof = await js('JSON.parse(localStorage.getItem("rift.profile.v1") || "{}")');
  const L = prof.legacy && prof.legacy.c1;
  if (!L || L.ending !== 'watch' || L.relay !== 'shut' || L.source !== 'played' || prof.lastChapter !== 1) throw new Error(`no Chapter 1 record: ${JSON.stringify(prof)}`);
  await shot('campaign-epilogue');
});
await step('campaign: at phone size the briefing and the debrief fit with their buttons reachable', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 2, mobile: true });
  await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await js('localStorage.removeItem("rift.campaign.v1"); localStorage.removeItem("rift.campaign.battle.v1")');
  await open('#debug');
  await js(`(() => { const c = ${C}.campaign; c.newCampaign('standard'); c.tutorialEnded('skipped'); })()`);
  await waitFor(visible('starmap'), 3000, 'star map');
  await js('document.querySelector("#starmapRoot [data-act=orders]") && document.querySelector("#starmapRoot [data-act=orders]").click()');
  await js(`window.__riftStarmap.tap('pale')`);
  await waitFor('document.querySelector("#starmapRoot [data-act=commit]:not([disabled])")', 3000, 'bottom sheet');
  await sleep(600); // the sheet slides in
  const sheet = await js(`(() => { const c = document.querySelector('#starmapRoot .sm-card'), b = document.querySelector('#starmapRoot [data-act=commit]').getBoundingClientRect(); return [c.getBoundingClientRect().height / innerHeight, b.bottom <= innerHeight + 1, b.height]; })()`);
  if (!sheet[1] || sheet[2] < 44) throw new Error(`the sheet's launch button ${JSON.stringify(sheet)}`);
  const small = await js(`[...document.querySelectorAll('#starmapRoot .sm-head button, #starmapRoot .sm-card.open button')]
    .filter((b) => b.offsetParent).map((b) => [b.dataset.act, b.getBoundingClientRect()]).filter(([, r]) => r.width < 44 || r.height < 44).map(([a, r]) => a + ' ' + Math.round(r.width) + 'x' + Math.round(r.height))`);
  if (small.length) throw new Error(`tap targets under 44 px: ${small.join(', ')}`);
  await shot('campaign-sheet-phone');
  await click('#starmapRoot [data-act=commit]');
  await waitFor(visible('briefing'), 3000, 'briefing');
  const r = await js(`(() => { const b = document.getElementById('brfBegin'); b.scrollIntoView(); const q = b.getBoundingClientRect(); return [q.width, q.height, q.bottom <= innerHeight + 1]; })()`);
  if (r[1] < 44 || !r[2]) throw new Error(`Begin button ${JSON.stringify(r)}`);
  await shot('campaign-briefing-phone');
  await click('#brfBack');
  await waitFor(`${visible('starmap')} && ${C}.state.phase === 'orders' && !${C}.state.battle`, 3000, 'back on the map, nothing spent');
  // a sheet opened and closed: the Report tab comes back (8.3: the report can always be reopened)
  await js(`window.__riftStarmap.tap('pale')`);
  await waitFor('document.querySelector("#starmapRoot .sm-card.open")', 3000, 'sheet again');
  await js('window.__riftStarmap.tapAt(5, 5)');
  await waitFor('!document.querySelector("#starmapRoot .sm-card.open") && !document.querySelector("#starmapRoot .sm-reportTab").hidden', 3000, 'Report tab back after the sheet closed');
  await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await chrome.send('Emulation.clearDeviceMetricsOverride');
});
await step('online: create a room, add a computer, start, simulate in lockstep', async () => {
  await open('#debug');
  await click('#btnOnline');
  await waitFor('document.getElementById("netState").className === "ok"', 8000, 'connected');
  await click('#btnCreate');
  await waitFor('!document.getElementById("lobby").hidden', 5000, 'lobby');
  await js(`(() => { const s = document.querySelector('#lobbySeats .prow:nth-child(2) select[data-k=kind]'); s.value = 'ai:normal'; s.dispatchEvent(new Event('change')); })()`);
  await waitFor(`document.querySelectorAll('#lobbySeats .prow select[data-k=faction]').length >= 2`, 5000, 'AI seat');
  await shot('lobby');
  await click('#btnStart');
  await waitFor('window.__rift.S.session && window.__rift.S.session.online && window.__rift.S.session.game.tick > 40', 10000, 'online ticks');
  // the chat button belongs to the touch UI (TOUCH.md 5.1): a desktop keeps Enter, and its top bar does not change
  const chat = await js(`[document.getElementById('chatBtn').hidden, getComputedStyle(document.getElementById('chatBtn')).display, getComputedStyle(document.getElementById('rail')).display]`);
  if (chat[0] || chat[1] !== 'none' || chat[2] !== 'none') throw new Error(`desktop online: chat button / rail ${JSON.stringify(chat)}`);
});
await step('online: the connection drops, the banner shows, reconnecting gives back control', async () => {
  const S = 'window.__rift.S';
  if (!(await js(`!!(${S}.session && ${S}.session.online && !${S}.session.game.over)`))) {
    await open('#debug');
    await click('#btnOnline');
    await waitFor('document.getElementById("netState").className === "ok"', 8000, 'connected');
    await click('#btnCreate');
    await waitFor('!document.getElementById("lobby").hidden', 5000, 'lobby');
    await js(`(() => { const s = document.querySelector('#lobbySeats .prow:nth-child(2) select[data-k=kind]'); s.value = 'ai:normal'; s.dispatchEvent(new Event('change')); })()`);
    await waitFor(`document.querySelectorAll('#lobbySeats .prow select[data-k=faction]').length >= 2`, 5000, 'AI seat');
    await click('#btnStart');
    await waitFor(`${S}.session && ${S}.session.online && ${S}.session.game.tick > 40`, 10000, 'online ticks');
  }
  const room = await js(`${S}.room.id`);
  if (!(await js(`localStorage.getItem('rift.claim.${room}') === ${S}.token`))) throw new Error('no claim token stored for the running game');
  // close the socket and point the reconnects at a closed port for a moment
  await js(`(() => { const s = ${S}; s.__url = s.net.url; s.net.url = 'ws://127.0.0.1:9/'; s.net.ws.close(); })()`);
  await waitFor(`!document.getElementById('netBanner').hidden && /Your seat is held/.test(document.getElementById('netBanner').textContent)`, 5000, 'connection-lost banner');
  const t0 = await js(`${S}.session.game.tick`);
  await sleep(1500);
  const t1 = await js(`${S}.session.game.tick`);
  if (t1 - t0 > 6) throw new Error(`the game ran on without the server: ${t0} -> ${t1}`);
  await shot('net-banner');
  await js(`${S}.net.url = ${S}.__url`);
  await waitFor(`document.getElementById('netBanner').hidden`, 15000, 'banner gone after the reconnect');
  await waitFor(`[...document.querySelectorAll('#alerts .alert')].some((d) => /You are back in control/.test(d.textContent))`, 3000, '"You are back in control."');
  await waitFor(`${S}.room && ${S}.room.seats[0].kind === 'human' && ${S}.room.seats[0].connected`, 3000, 'seat human and connected');
  // control: a hold order from the player is applied by the simulation
  const id = await js(`(() => { const s = ${S}.session; const e = s.game.ents.find((x) => !x.dead && x.owner === s.seat && window.__rift.TYPES[x.t].kind === 'unit'); return e.id; })()`);
  await js(`${S}.session.send({ t: 'hold', ids: [${id}] })`);
  await waitFor(`(() => { const e = ${S}.session.game.ents.find((x) => x.id === ${id}); return e && e.orders[0] && e.orders[0].k === 'hold'; })()`, 5000, 'the hold order applied');
  // a new page (no sessionStorage token): the claim token in localStorage takes the seat back. Leave for about:blank
  // first: a hash-only change would stay in the same document and never send the claim.
  await js(`sessionStorage.removeItem('rift.token'); window.__oldPage = 1`);
  await chrome.send('Page.navigate', { url: 'about:blank' });
  await waitFor(`location.href === 'about:blank'`, 5000, 'about:blank');
  await open(`#room=${room}&debug`);
  if (await js(`window.__oldPage === 1`)) throw new Error('still the old page');
  await waitFor(`${S}.session && ${S}.session.online && ${S}.ui && ${S}.session.seat === 0 && document.getElementById('loading').hidden`, 15000, 'back in the game from a new page');
  await waitFor(`[...document.querySelectorAll('#alerts .alert')].some((d) => /You are back in control/.test(d.textContent))`, 5000, '"You are back in control." on the new page');
  const t2 = await js(`${S}.session.game.tick`);
  await waitFor(`${S}.session.game.tick > ${t2 + 20}`, 5000, 'the reclaimed game runs');
  // leaving while the connection is down: the leave waits for the reconnect, which must not put us back in the game
  await js(`(() => { const s = ${S}; s.__url = s.net.url; s.net.url = 'ws://127.0.0.1:9/'; s.net.ws.close(); })()`);
  await waitFor(`!document.getElementById('netBanner').hidden`, 5000, 'connection-lost banner before leaving');
  await js(`(() => { document.getElementById('menuBtn').click(); document.getElementById('menuQuit').click(); })()`);
  await waitFor(`localStorage.getItem('rift.claim.${room}') === null && !document.getElementById('online').hidden`, 3000, 'claim cleared on leave');
  await js(`${S}.net.url = ${S}.__url`);
  await waitFor(`document.getElementById("netState").className === "ok"`, 15000, 'reconnected after leaving');
  await sleep(800);
  const after = await js(`[${S}.session === null, !document.getElementById('online').hidden, localStorage.getItem('rift.claim.${room}')]`);
  if (!after[0] || !after[1] || after[2] !== null) throw new Error(`the reconnect brought the left game back: ${JSON.stringify(after)}`);
  // the game runs on with the computer and is listed to watch; a watcher sees the whole map and the watcher count
  await js(`document.getElementById('btnRefresh').click()`);
  await waitFor(`document.querySelector('#roomList button[data-room=\"${room}\"][data-act=watch]:not([disabled])')`, 5000, 'Watch button in the public list');
  await js(`document.querySelector('#roomList button[data-room="${room}"]').click()`);
  await waitFor(`${S}.session && ${S}.session.online && ${S}.session.seat === -1 && ${S}.ui && document.getElementById('loading').hidden`, 15000, 'watching');
  await waitFor(`!document.getElementById('watchCount').hidden && document.getElementById('watchCount').textContent === '👁 1'`, 3000, 'watcher count');
  // a watcher's connection drops for a moment: after the reconnect it watches the same game again
  await js(`(() => { const s = ${S}; s.__url = s.net.url; s.net.url = 'ws://127.0.0.1:9/'; s.net.ws.close(); })()`);
  await waitFor(`!document.getElementById('netBanner').hidden`, 5000, 'watcher: connection-lost banner');
  await sleep(800);
  await js(`${S}.net.url = ${S}.__url`);
  await waitFor(`document.getElementById('netBanner').hidden && document.getElementById("netState").className === "ok"`, 15000, 'watcher: reconnected');
  await sleep(800);
  const w = await js(`[!!${S}.session, ${S}.session && ${S}.session.seat, document.getElementById('online').hidden, ${S}.session && ${S}.session.game.tick]`);
  if (!w[0] || w[1] !== -1 || !w[2]) throw new Error(`watcher not watching after the reconnect: ${JSON.stringify(w)}`);
  await waitFor(`${S}.session && ${S}.session.game.tick > ${w[3] + 20}`, 5000, 'watcher: the game runs on');
  await js(`(() => { document.getElementById('menuBtn').click(); document.getElementById('menuQuit').click(); })()`);
  await waitFor(`!document.getElementById('online').hidden`, 3000, 'back to the online screen');
});
await step('online: the server restarts (a deploy): the notice shows, the page reconnects and the game goes on', async () => {
  if (!DATA) throw new Skip('needs its own server (not RIFT_URL)');
  const S = 'window.__rift.S';
  await open('#debug');
  await click('#btnOnline');
  await waitFor('document.getElementById("netState").className === "ok"', 8000, 'connected');
  await click('#btnCreate');
  await waitFor('!document.getElementById("lobby").hidden', 5000, 'lobby');
  await js(`(() => { const s = document.querySelector('#lobbySeats .prow:nth-child(2) select[data-k=kind]'); s.value = 'ai:normal'; s.dispatchEvent(new Event('change')); })()`);
  await waitFor(`document.querySelectorAll('#lobbySeats .prow select[data-k=faction]').length >= 2`, 5000, 'AI seat');
  await click('#btnStart');
  await waitFor(`${S}.session && ${S}.session.online && ${S}.session.game.tick > 40`, 10000, 'online ticks');
  const room = await js(`${S}.room.id`);
  // a hold order before the restart
  const id = await js(`(() => { const s = ${S}.session; const e = s.game.ents.find((x) => !x.dead && x.owner === s.seat && window.__rift.TYPES[x.t].kind === 'unit'); return e.id; })()`);
  await js(`${S}.session.send({ t: 'hold', ids: [${id}] })`);
  await waitFor(`(() => { const e = ${S}.session.game.ents.find((x) => x.id === ${id}); return e && e.orders[0] && e.orders[0].k === 'hold'; })()`, 5000, 'the hold order applied');
  // SIGTERM, then the same port again with the same data dir (deploy/deploy.sh restarts the unit)
  const port = new URL(base).port;
  await server.stop();
  await waitFor(`!document.getElementById('netBanner').hidden && /Server restarting/.test(document.getElementById('netBanner').textContent)`, 5000, 'the restart banner');
  const t0 = await js(`${S}.session.game.tick`);
  await shot('restart-banner');
  await sleep(1000);
  server = await startServer({ port, env: { RIFT_DATA: DATA } });
  await waitFor(`document.getElementById('netBanner').hidden && document.getElementById("netState").className === "ok"`, 15000, 'reconnected after the restart');
  await waitFor(`${S}.room && ${S}.room.id === '${room}' && !${S}.room.paused && ${S}.room.seats[0].kind === 'human' && ${S}.room.seats[0].connected`, 5000, 'the same game, our seat, running');
  await waitFor(`${S}.session.game.tick > ${t0 + 40}`, 8000, 'the game goes on');
  const same = await js(`(() => { const e = ${S}.session.game.ents.find((x) => x.id === ${id}); return !!e; })()`);
  if (!same) throw new Error('the unit from before the restart is gone');
  // our orders still work: move the same unit away
  await js(`(() => { const s = ${S}.session; const e = s.game.ents.find((x) => x.id === ${id}); s.send({ t: 'move', ids: [${id}], x: e.x + 512, y: e.y, q: false }); })()`);
  await waitFor(`(() => { const e = ${S}.session.game.ents.find((x) => x.id === ${id}); return e && e.orders[0] && e.orders[0].k === 'move'; })()`, 5000, 'a move order after the restart');
  // and the game is still the same one on the server: a reload (same version) catches up into the same seat
  await chrome.send('Page.navigate', { url: 'about:blank' });
  await waitFor(`location.href === 'about:blank'`, 5000, 'about:blank');
  await open(`#room=${room}&debug`);
  await waitFor(`${S}.session && ${S}.session.online && ${S}.ui && ${S}.session.seat === 0 && document.getElementById('loading').hidden`, 15000, 'back in the game after a reload');
  const t1 = await js(`${S}.session.game.tick`);
  if (t1 < t0) throw new Error(`the reloaded game is behind the restart: ${t1} < ${t0}`);
  await js(`(() => { document.getElementById('menuBtn').click(); document.getElementById('menuQuit').click(); })()`);
  await waitFor(`!document.getElementById('online').hidden`, 3000, 'back to the online screen');
});
// ---------------------------------------------------------------- touch (docs/TOUCH.md 8.3, steps 1-3 of 8.1)
await step('tech setting (Deep Tier, ADVANCED.md 3.12): shown to everyone as Deep Tier (preview) in the skirmish and the lobby', async () => {
  // shown with its heading and description; Classic by default (no setup.tech)
  await open('#debug');
  await js(`localStorage.removeItem('rift.tech')`);
  await js('window.__rift.openSkirmish()');
  if (await js('document.getElementById("skTechRow").hidden')) throw new Error('skirmish tech control hidden');
  const opt = await js(`document.querySelector('#skTech option[value=deep]').textContent`);
  if (opt !== 'Deep Tier (preview)') throw new Error(`option ${opt}`);
  if (await js(`document.getElementById('skTech').value`) !== 'classic') throw new Error('not Classic by default');
  await js(`(() => { const s = document.getElementById('skTech'); s.value = 'deep'; s.dispatchEvent(new Event('change')); })()`);
  // the default opponent is Easy: its row says it plays Classic
  if (!(await js(`/Easy plays Classic/.test(document.getElementById('skPlayers').textContent)`))) throw new Error('no Easy note');
  await shot('skirmish-tech');
  await click('#skStart');
  await waitFor('window.__rift.S.session && window.__rift.S.session.game.tick > 20', 15000, 'game ticks');
  const t = await js('window.__rift.S.session.game.tech');
  if (t !== 'deep') throw new Error(`skirmish tech ${t}`);
  // the pause menu names the setting
  await js('document.getElementById("menuBtn").click()');
  const mt = await js(`(() => { const m = document.getElementById('menuTech'); return m.hidden ? '' : m.textContent; })()`);
  if (mt !== 'Tech: Deep Tier (preview)') throw new Error(`menu ${mt}`);
  // the result screen names it too
  await click('#menuResume');
  await js(`window.__rift.S.session.send({ t: 'surrender' })`);
  await waitFor('!document.getElementById("result").hidden', 10000, 'result screen');
  const rt = await js(`document.getElementById('resStats').textContent`);
  if (!rt.includes('Tech: Deep Tier (preview)')) throw new Error(`result screen: ${rt.slice(0, 80)}`);
  await js(`localStorage.removeItem('rift.tech')`);
  // the lobby, reached straight from a fresh page (creating the room replaces the URL's hash before the lobby shows):
  // the host switches the room to Deep Tier, everyone sees it, the started game is Deep Tier
  await reopen('#debug');
  await click('#btnOnline');
  await waitFor('document.getElementById("netState").className === "ok"', 8000, 'connected');
  await click('#btnCreate');
  await waitFor('!document.getElementById("lobby").hidden', 5000, 'lobby');
  if (await js('document.getElementById("lobbyTechRow").hidden || document.getElementById("lobbyTech").disabled')) throw new Error('lobby tech control not usable by the host');
  await js(`(() => { const s = document.getElementById('lobbyTech'); s.value = 'deep'; s.dispatchEvent(new Event('change')); })()`);
  await waitFor(`document.getElementById('lobbyTech').value === 'deep' && window.__rift.S.room && window.__rift.S.room.tech === 'deep'`, 5000, 'room tech deep');
  await js(`(() => { const s = document.querySelector('#lobbySeats .prow:nth-child(2) select[data-k=kind]'); s.value = 'ai:normal'; s.dispatchEvent(new Event('change')); })()`);
  await waitFor(`document.querySelectorAll('#lobbySeats .prow select[data-k=faction]').length >= 2`, 5000, 'AI seat');
  await shot('lobby-tech');
  await click('#btnStart');
  await waitFor('window.__rift.S.session && window.__rift.S.session.online && window.__rift.S.session.game.tick > 20', 10000, 'online ticks');
  const ot = await js('window.__rift.S.session.game.tech');
  if (ot !== 'deep') throw new Error(`online tech ${ot}`);
  const room = await js('window.__rift.S.room.id');
  await js('document.getElementById("menuBtn").click(); document.getElementById("menuQuit").click()');
  // the game runs on with the computer; the public games list tags it Deep Tier
  await waitFor(`!document.getElementById('online').hidden`, 3000, 'back to the online screen');
  await js(`document.getElementById('btnRefresh').click()`);
  await waitFor(`(() => { const b = document.querySelector('#roomList button[data-room="${room}"]'); const row = b && b.closest('.roomrow'); return !!row && !!row.querySelector('.tag') && row.querySelector('.tag').textContent === 'Deep Tier'; })()`, 5000, 'the Deep Tier tag in the public games list');
  await reopen('#debug'); // the next steps play Classic
});
await step('Deep Tier build page and research (ADVANCED.md 4.0, 3.2): Advanced (V) opens the second page, the tier-3 structure, research icons', async () => {
  await open('#debug');
  await js(`(() => { const R = window.__rift; localStorage.setItem('rift.tech', 'deep'); R.SK.tech = 'deep'; R.SK.map = 'duel'; R.SK.rows = null; R.openSkirmish(); })()`);
  await click('#skStart');
  await waitFor('window.__rift.S.session && window.__rift.S.session.game.tick > 20', 15000, 'game ticks');
  if (await js('window.__rift.S.session.game.tech') !== 'deep') throw new Error('not Deep Tier');
  // a worker, its build menu, Advanced
  await js(`(() => { const R = window.__rift, s = R.S.session; const w = s.game.ents.find((e) => e.owner === s.seat && R.TYPES[e.t].tags.includes('worker')); R.S.ui.setSelection([w.id]); R.S.ui.sub = 'build'; R.S.ui.hud.refreshCard(true); })()`);
  const names = async () => js(`window.__rift.S.ui.hud.slots.map((s) => s ? s.name : null)`);
  let n = await names();
  if (n[6] !== 'Advanced') throw new Error(`slot 6 ${n[6]}`);
  await key('v');
  await waitFor(`window.__rift.S.ui.sub === 'adv'`, 3000, 'the Advanced page');
  n = await names();
  const t3 = await js(`(() => { const R = window.__rift, s = R.S.session; return R.TYPES[{ forge: 'f_crane', thorn: 't_taproot', lumen: 'l_lens' }[s.game.players[s.seat].faction]].name; })()`);
  if (!n.includes(`Build ${t3}`)) throw new Error(`adv page ${n} without ${t3}`);
  await shot('deep-advanced-page');
  await key('Escape');
  await waitFor(`window.__rift.S.ui.sub === 'build'`, 3000, 'Escape: back to the first page');
  await key('Escape');
  await waitFor(`!window.__rift.S.ui.sub`, 3000, 'Escape: out of the menu');
  // the faction lab's research card: Weapons III locked with the sim's reason (the tier-3 structure), an icon per key
  const card = JSON.parse(await js(`(() => { const R = window.__rift, S = R.S, s = S.session, g = s.game, me = s.seat, p = g.players[me];
    s.paused = true; p.up.w = 2; p.up.a = 2;
    const lab = { forge: 'f_armory', thorn: 't_pool', lumen: 'l_archive' }[p.faction];
    const hub = g.ents.find((e) => e.owner === me && R.TYPES[e.t].tags.includes('hub'));
    const b = R.simTest.spawnBuilding(g, lab, me, hub.tx - 6, hub.ty + 4, true);
    S.ui.setSelection([b.id]); S.ui.hud.refreshCard(true);
    const out = S.ui.hud.slots.slice(0, 4).map((x) => x && { name: x.name, why: x.why || '', icon: x.iconAction || x.type || '' });
    return JSON.stringify({ out, t3: R.TYPES[{ forge: 'f_crane', thorn: 't_taproot', lumen: 'l_lens' }[p.faction]].name }); })()`));
  if (!card.out[0] || card.out[0].name !== 'Research Weapons III' || card.out[0].why !== `Requires ${card.t3}`) throw new Error(JSON.stringify(card));
  if (!card.out[2] || !card.out[2].icon.startsWith('up:')) throw new Error(`no unit research icon: ${JSON.stringify(card)}`);
  await shot('deep-research-card');
  await js('window.__rift.S.session.paused = false');
  await js('document.getElementById("menuBtn").click(); document.getElementById("menuQuit").click()');
  await js(`localStorage.removeItem('rift.tech')`);
});
await step('8-player skirmish at phone width: 8 rows, teams 1-8, colours cycle past closed rows, 7 computers play', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  try {
    await open('#debug');
    await js(`(() => { const R = window.__rift; R.SK.map = 'saltire'; R.SK.rows = null; R.openSkirmish(); })()`);
    const rows = await js(`document.querySelectorAll('#skPlayers .prow').length`);
    if (rows !== 8) throw new Error(`${rows} rows`);
    // the default: you, one Easy computer, six closed rows; a swatch click finds a free colour (closed rows hold none)
    const c0 = await js(`window.__rift.SK.rows[1].color`);
    await js(`document.querySelector('#skPlayers .prow:nth-child(2) [data-k=color]').click()`);
    const c1 = await js(`window.__rift.SK.rows[1].color`);
    if (c0 === c1) throw new Error('the colour swatch did not change colour');
    for (let i = 3; i <= 8; i++) await js(`(() => { const s = document.querySelector('#skPlayers .prow:nth-child(${i}) select[data-k=kind]'); s.value = 'ai:normal'; s.dispatchEvent(new Event('change')); })()`);
    const info = await js(`(() => { const R = window.__rift; return { teams: document.querySelectorAll('#skPlayers .prow:nth-child(8) select[data-k=team] option').length, team8: Number(document.querySelector('#skPlayers .prow:nth-child(8) select[data-k=team]').value), colors: new Set(R.SK.rows.map((r) => r.color)).size, start: getComputedStyle(document.querySelector('#skirmish .card > .row:last-child')).position }; })()`);
    if (info.teams !== 8 || info.team8 !== 7 || info.colors !== 8) throw new Error(JSON.stringify(info));
    // one line per seat at phone width (BACKLOG "Skirmish rows on phones"): about 56 px, not two lines of 110; in a
    // Deep Tier game the Easy computer's "Easy plays Classic" note takes a short line of its own (style.css), about 77
    const hs = await js(`[...document.querySelectorAll('#skPlayers .prow')].map((r) => [Math.round(r.getBoundingClientRect().height), !!r.querySelector('.easynote')])`);
    if (hs.some(([h, note]) => h > (note ? 90 : 64))) throw new Error(`seat rows wrap: ${hs.map(([h, note]) => `${h}${note ? ' (note)' : ''}`).join(', ')} px`);
    await shot('skirmish-8-phone');
    await click('#skStart');
    await waitFor('window.__rift.S.session && window.__rift.S.session.game.tick > 100', 30000, 'game ticks');
    const g = await js(`(() => { const g = window.__rift.S.session.game; return { n: g.players.length, names: new Set(g.players.map((p) => p.name)).size, hubs: g.players.filter((p) => g.ents.some((e) => e.owner === p.seat && e.queue)).length }; })()`);
    if (g.n !== 8 || g.names !== 8 || g.hubs !== 8) throw new Error(JSON.stringify(g));
    await shot('skirmish-8-game');
  } finally {
    await js('window.__rift.S.ui && document.getElementById("menuQuit").click()');
    await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await chrome.send('Emulation.clearDeviceMetricsOverride');
  }
});
await step('desktop: a mouse-only browser gets no touch UI, and the battle HUD keeps its pre-touch geometry', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 600, deviceScaleFactor: 1, mobile: false });
  try {
    await chrome.send('Page.navigate', { url: 'about:blank' });
    await sleep(300);
    await open('#debug');
    await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
    await js(`(() => { const R = window.__rift; R.openSkirmish(); R.startSkirmish(); })()`);
    await waitFor('window.__rift.S.session && !document.getElementById("hud").hidden', 10000, 'skirmish');
    const r = await js(`({ cls: document.documentElement.className, input: document.documentElement.dataset.input,
      rects: ['#bottom', '#card', '#groups'].map((s) => { const b = document.querySelector(s).getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map(Math.round).join(','); }) })`);
    if (/touchui/.test(r.cls) || r.input !== 'mouse') throw new Error(`desktop input state ${JSON.stringify(r)}`);
    // recorded from the build before the touch work (TOUCH.md 8.3 desktop guard)
    // (the chips: one row of ten since the control-group chips for all ten keys, 476 px; four were 188 px)
    const want = ['0,400,1280,200', '982,420,290,172', '216,404,476,30'];
    if (r.rects.join(' ') !== want.join(' ')) throw new Error(`desktop HUD moved: ${r.rects.join(' ')} (want ${want.join(' ')})`);
    // the page hidden and shown again: the desktop battle carries on, no Resume battle bar (auto-pause is touch only)
    await js(`(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); })()`);
    await js(`(() => { Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.visibilityState; })()`);
    await sleep(200);
    const vis = await js(`({ paused: window.__rift.S.session.paused, bar: !document.getElementById('resumeBar').hidden })`);
    if (vis.paused || vis.bar) throw new Error(`desktop tab switch paused the battle: ${JSON.stringify(vis)}`);
  } finally {
    await chrome.send('Emulation.clearDeviceMetricsOverride');
    await js('window.__rift && window.__rift.S.ui && document.getElementById("menuQuit").click()').catch(() => {});
  }
});
/** CDP touch input (Emulation.setTouchEmulationEnabled must be on) */
// fingerR: the contact radius in CSS px. Chrome and WebKit report PointerEvent.width as twice it; a real iPad finger
// reports a radius of about 20 to 45, which the e2e steps must not filter as a palm.
let fingerR = 4;
const touchPt = ([x, y], i) => ({ x, y, id: i, radiusX: fingerR, radiusY: fingerR, force: 1 });
const touch = (type, pts) => chrome.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(touchPt) });
const tap = async (x, y) => { await touch('touchStart', [[x, y]]); await sleep(60); await touch('touchEnd', []); await sleep(80); };
const hold = async (x, y, ms = 550) => { await touch('touchStart', [[x, y]]); await sleep(ms); };
async function dragTo(path, ms = 300) {
  for (let i = 1; i < path.length; i++) { await touch('touchMove', [path[i]]); await sleep(ms / path.length); }
  await touch('touchEnd', []);
  await sleep(100);
}
// ---------------------------------------------------------------- touch, steps 4-6 of TOUCH.md 8.1 (8.3 steps 1, 7-13)
// These run before the phone gesture step: its emulated two-finger touches can upset later CDP touches.
const U = 'window.__rift.S.ui';
const rectOf = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return r.width ? [r.left + r.width / 2, r.top + r.height / 2, r.width, r.height] : null; })()`);
async function tapEl(sel) {
  // a control below the fold of a scrolling screen (the pause menu on a small phone) is scrolled to first, as a player would
  await js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (e) e.scrollIntoView({ block: 'nearest' }); })()`);
  const r = await rectOf(sel);
  if (!r) throw new Error(`no visible ${sel}`);
  await tap(r[0], r[1]);
}
/** a fresh page under phone or tablet emulation, a Forge skirmish without the enemy computer player, ore topped up */
async function bootTouch(width, height, coach = [1, 2, 3], map = 'duel', tech = 'classic', faction = 'forge') {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true, screenOrientation: width > height ? { type: 'landscapePrimary', angle: 90 } : { type: 'portraitPrimary', angle: 0 } });
  await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await chrome.send('Page.navigate', { url: 'about:blank' });
  await sleep(300);
  await open('#debug');
  await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
  await js(`localStorage.setItem('rift.touch.v1', JSON.stringify({ coach: ${JSON.stringify(coach)} })); localStorage.setItem('rift.faction', '${faction}'); localStorage.setItem('rift.map', '${map}')`);
  await js(`(() => { const R = window.__rift; R.SK.rows = null; R.SK.map = '${map}'; R.SK.tech = '${tech}'; R.openSkirmish(); R.startSkirmish(); })()`);
  await waitFor('window.__rift.S.session && window.__rift.S.session.game.tick > 20 && !document.getElementById("hud").hidden', 15000, 'touch skirmish');
  await js(`(() => { const S = window.__rift.S, g = S.session.game; for (const p of g.players) if (p.seat !== S.session.seat) p.ai = null; g.players[S.session.seat].ore = 5000;
    window.__sent = []; const s0 = S.session.send.bind(S.session); S.session.send = (c) => { window.__sent.push(c); s0(c); }; })()`);
}
async function endTouch() {
  await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await chrome.send('Emulation.clearDeviceMetricsOverride');
  await js('window.__rift && window.__rift.S.ui && document.getElementById("menuQuit").click()').catch(() => {});
}
const workersJS = `window.__rift.S.session.game.ents.filter(e => !e.dead && e.owner === window.__rift.S.session.seat && e.orders && window.__rift.TYPES[e.t].tags.includes('worker'))`;
const hubJS = `window.__rift.S.session.game.ents.find(e => !e.dead && e.owner === window.__rift.S.session.seat && window.__rift.TYPES[e.t].tags.includes('hub'))`;
const modeBarText = () => js(`document.getElementById('modeBar').hidden ? '' : document.getElementById('modeText').textContent`);

/** in the page: every layout rule of 8.3 steps 1-3 that fails, as text */
const PROBE = `window.__probe = (what) => {
  const W = innerWidth, H = innerHeight, cs0 = getComputedStyle(document.documentElement);
  const ins = ['--sat', '--sar', '--sab', '--sal'].map((k) => parseFloat(cs0.getPropertyValue(k)) || 0);
  const shown = (e) => { if (!e) return null; for (let p = e; p && p !== document.body; p = p.parentElement) { const c = getComputedStyle(p); if (c.display === 'none' || c.visibility === 'hidden') return null; }
    const r = e.getBoundingClientRect(); return r.width > 0.5 && r.height > 0.5 ? r : null; };
  const name = (e) => '#' + (e.id || e.className.split(' ')[0] || e.tagName) + (e.dataset && e.dataset.i ? '[' + e.dataset.i + ']' : '');
  const bad = [];
  // 1. targets: 44x44 (card buttons 40x44 under 380 px)
  for (const e of document.querySelectorAll('#hud button, #hud .cmd, #hud .grp, #hud select, #hud a')) {
    const r = shown(e); if (!r || r.right <= 0 || r.left >= W || r.bottom <= 0 || r.top >= H) continue;
    if (e.closest('#tutConfirm, #commsLog')) continue;
    const minW = e.classList.contains('cmd') && W < 380 ? 40 : 44;
    if (r.width < minW - 0.5 || r.height < 43.5) bad.push('small ' + name(e) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
  }
  // 2. no overlap between the chrome and the lane items; all inside the safe area
  const laneKids = [...document.querySelectorAll('#lane > *')].filter((e) => shown(e));
  const ids = ['topbar', 'mmWrap', 'panel', 'card', 'groups', 'grpMore', 'rail', 'strip', 'tutPanel', 'objective', 'placeBar', 'inspect', 'commsStack', 'radioTicker', 'alerts', 'modeBar', 'coach'];
  // a landscape phone's groups 5-9 and 0 sit outside the #groups box: the open strip as one box, else each inline chip
  const gb = document.getElementById('groups');
  const hi = gb && gb.classList.contains('more-open') ? [document.getElementById('grpHi')] : [...document.querySelectorAll('#grpHi .grp')];
  const els = [...new Set([...ids.map((id) => document.getElementById(id)), ...hi, ...laneKids])].filter((e) => e && shown(e));
  const R = els.map((e) => [e, shown(e)]);
  for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) {
    const [a, ra] = R[i], [b, rb] = R[j];
    if (a.contains(b) || b.contains(a)) continue;
    const ox = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left), oy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
    if (ox > 1 && oy > 1) bad.push('overlap ' + name(a) + ' / ' + name(b));
  }
  for (const [e, r] of R) {
    const box = e.id === 'topbar' ? [...e.children].map(shown).filter(Boolean) : [r];
    for (const q of box) if (q.left < ins[3] - 0.5 || q.top < ins[0] - 0.5 || q.right > W - ins[1] + 0.5 || q.bottom > H - ins[2] + 0.5)
      bad.push('outside the safe area ' + name(e) + ' ' + [q.left, q.top, q.right, q.bottom].map(Math.round));
  }
  // phones: at most one lane item
  const lay = document.documentElement.dataset.layout;
  if (/^phone/.test(lay) && laneKids.length > 1) bad.push('lane shows ' + laneKids.map(name).join(' + '));
  // 3. the clear map share
  // the map not covered by fixed chrome (the top bar's content, the bottom HUD or the phone columns and dock, the
  // chips, the rail, the strip), sampled every 8 px; and the clear rectangle viewRect() that centring uses
  const fixed = ['mmWrap', 'panel', 'card', 'groups', 'rail', 'strip'].map((id) => shown(document.getElementById(id)))
    .concat([...document.getElementById('topbar').children].map(shown)).filter(Boolean);
  let free = 0, all = 0;
  for (let y = 4; y < H; y += 8) for (let x = 4; x < W; x += 8) { all++; if (!fixed.some((r) => x >= r.left && x < r.right && y >= r.top && y < r.bottom)) free++; }
  const v = window.__rift.S.ui.viewRect();
  return { bad: bad.map((s) => what + ': ' + s), share: free / all, rect: (v.w * v.h) / (W * H), lay, lane: laneKids.map(name) };
};`;
async function probe(what) { return js(`window.__probe(${JSON.stringify(what)})`); }

// ---------------------------------------------------------------- control groups 0-9 (CAMPAIGN.md 7.2, TOUCH.md 2.2)
/** a digit with modifiers (2 Ctrl, 8 Shift) as a real key: Shift+0 is ")" on a US layout, so the game reads e.code */
async function digitKey(d, modifiers = 0) {
  const key = modifiers & 8 ? ')!@#$%^&*('[d] : String(d);
  await chrome.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: `Digit${d}`, windowsVirtualKeyCode: 48 + d, modifiers, text: modifiers & 2 ? undefined : key });
  await chrome.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: `Digit${d}`, windowsVirtualKeyCode: 48 + d, modifiers });
}
const chipText = (n) => js(`(() => { const b = document.getElementById('grp${n}'); return b ? b.querySelector('span').textContent + (b.classList.contains('filled') ? '*' : '') : null; })()`);
await step('control groups by keyboard (all ten keys): Ctrl+5 and Ctrl+0 save, Shift+0 adds, 5 and 0 recall, 0 twice centres; chips 1-9 and 0 in one row show the counts; - and = still zoom', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  try {
    await chrome.send('Page.navigate', { url: 'about:blank' });
    await sleep(300);
    await open('#debug');
    await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
    await js(`(() => { const R = window.__rift; R.SK.rows = null; R.openSkirmish(); R.startSkirmish(); })()`);
    await waitFor('window.__rift.S.session && window.__rift.S.session.game.tick > 20 && !document.getElementById("hud").hidden', 15000, 'skirmish');
    await js(`(() => { const S = window.__rift.S; for (const p of S.session.game.players) if (p.seat !== S.session.seat) p.ai = null; })()`);
    // ten chips in keyboard order, one row
    const row = await js(`[...document.querySelectorAll('#groups .grp')].filter(b => b.getBoundingClientRect().width).map(b => [b.dataset.n || 'more', Math.round(b.getBoundingClientRect().top)])`);
    if (row.map((r) => r[0]).join('') !== '1234567890') throw new Error(`chips ${JSON.stringify(row)}`);
    if (new Set(row.map((r) => r[1])).size !== 1) throw new Error(`chips not in one row: ${JSON.stringify(row)}`);
    const ws = await js(`${workersJS}.map(e => e.id)`);
    await js(`${U}.setSelection(${JSON.stringify(ws.slice(0, 3))})`);
    await digitKey(5, 2);
    await waitFor(`${U}.group(5).length === 3`, 2000, 'Ctrl+5 saves group 5');
    await js(`${U}.setSelection(${JSON.stringify(ws.slice(3, 5))})`);
    await digitKey(0, 2);
    await waitFor(`${U}.group(0).length === 2`, 2000, 'Ctrl+0 saves group 0');
    await js(`${U}.setSelection(${JSON.stringify(ws.slice(5, 6))})`);
    await digitKey(0, 8);
    await waitFor(`${U}.group(0).length === 3`, 2000, 'Shift+0 adds to group 0');
    await sleep(100);
    if ((await chipText(5)) !== '3*' || (await chipText(0)) !== '3*' || (await chipText(9)) !== '+') throw new Error(`chips 5 / 0 / 9 read ${await chipText(5)} / ${await chipText(0)} / ${await chipText(9)}`);
    await digitKey(5);
    await waitFor(`${U}.sel.length === 3 && ${JSON.stringify(ws.slice(0, 3))}.every(id => ${U}.sel.includes(id))`, 2000, '5 recalls group 5');
    await sleep(400); // a second press within PAIR_MS would centre
    // 0 twice centres on group 0: the camera far away first, then where centerOn puts it (camera units are tiles); the
    // game is paused meanwhile, or the group's first worker walks on between the measure and the second press
    await js(`window.__rift.S.session.paused = true`);
    const want = await js(`(() => { const ui = ${U}, e = ui.game.byId.get(${ws[3]}); ui.centerOn(e.x, e.y); const c = [ui.cam.x, ui.cam.y]; ui.centerOn(ui.game.map.w * 128, ui.game.map.h * 128); return c; })()`);
    await digitKey(0);
    await waitFor(`${U}.sel.length === 3 && ${U}.sel.includes(${ws[5]})`, 2000, '0 recalls group 0');
    const far = await js(`[${U}.cam.x, ${U}.cam.y]`);
    if (Math.hypot(far[0] - want[0], far[1] - want[1]) < 3) throw new Error(`the camera was not moved away first: ${far} ${want}`);
    await digitKey(0);
    await sleep(150);
    const got = await js(`[${U}.cam.x, ${U}.cam.y]`);
    if (Math.hypot(got[0] - want[0], got[1] - want[1]) > 0.05) throw new Error(`0 twice did not centre on group 0: cam ${got} want ${want}`);
    await js(`window.__rift.S.session.paused = false`);
    // - and = are the zoom keys, never groups
    const z0 = await js(`${U}.cam.zoom`);
    await key('-');
    await sleep(100);
    const z1 = await js(`${U}.cam.zoom`);
    await key('=');
    await sleep(100);
    const z2 = await js(`${U}.cam.zoom`);
    if (!(z1 < z0 && z2 > z1)) throw new Error(`- / = zoom: ${z0} -> ${z1} -> ${z2}`);
    if (await js(`Object.keys(${U}.groups).some(k => !/^[0-9]$/.test(k))`)) throw new Error(`a group outside 0-9: ${await js(`Object.keys(${U}.groups)`)}`);
    await shot('groups-keyboard-1366x768');
  } finally {
    await chrome.send('Emulation.clearDeviceMetricsOverride');
    await js('window.__rift && window.__rift.S.ui && document.getElementById("menuQuit").click()').catch(() => {});
  }
});
/** touch: save a group on a chip above 4, Clear, recall it with one tap (phoneL: through the "more" chip) */
async function groupsTouchRun(width, height, name) {
  await bootTouch(width, height);
  try {
    await js(PROBE);
    const lay = await js(`document.documentElement.dataset.layout`);
    const ws = await js(`${workersJS}.map(e => e.id)`);
    await js(`${U}.setSelection(${JSON.stringify(ws.slice(0, 3))})`);
    await sleep(200);
    if (lay === 'phoneL') {
      // 1-4 and the "more" chip; 5-9 and 0 only in its strip while none is filled
      if (await rectOf('#grp7')) throw new Error('chip 7 shown before the strip opens');
      await tapEl('#grpMore');
      await waitFor(`document.getElementById('groups').classList.contains('more-open') && document.getElementById('grp0').getBoundingClientRect().width >= 44`, 2000, 'the "more" strip');
      const p = await probe('more strip');
      if (p.bad.length) throw new Error(p.bad.join('; '));
      await shot(`groups-${name}-strip`);
    } else {
      const grid = await js(`[...document.querySelectorAll('#groups .grp')].filter(b => b.getBoundingClientRect().width).map(b => b.dataset.n || 'more').join('')`);
      if (grid !== '1234567890') throw new Error(`chips ${grid}`);
    }
    await tapEl('#grp7');
    await waitFor(`${U}.group(7).length === 3`, 2000, 'chip 7 saves the selection');
    if (lay === 'phoneL') {
      await waitFor(`!document.getElementById('groups').classList.contains('more-open')`, 2000, 'the strip closes after a chip');
      // a filled higher group shows beside the "more" chip: one tap away
      if (!(await rectOf('#grp7'))) throw new Error('filled chip 7 not shown inline');
    }
    if ((await chipText(7)) !== '3*') throw new Error(`chip 7 reads ${await chipText(7)}`);
    await tapEl('#clearBtn');
    await waitFor(`${U}.sel.length === 0`, 2000, 'Clear deselects');
    await sleep(400);
    await tapEl('#grp7');
    await waitFor(`${U}.sel.length === 3 && ${JSON.stringify(ws.slice(0, 3))}.every(id => ${U}.sel.includes(id))`, 2000, 'a tap on chip 7 recalls the group');
    // group 0 the same way
    await js(`${U}.setSelection(${JSON.stringify(ws.slice(3, 5))})`);
    await sleep(400);
    if (lay === 'phoneL') await tapEl('#grpMore');
    await tapEl('#grp0');
    await waitFor(`${U}.group(0).length === 2`, 2000, 'chip 0 saves the selection');
    const p = await probe('filled');
    if (p.bad.length) throw new Error(p.bad.join('; '));
    await shot(`groups-${name}`);
  } finally {
    await endTouch();
  }
}
await step('control groups by touch on a phone held upright (390x844): a 5x2 grid of chips, chip 7 saves and recalls, chip 0 saves', () => groupsTouchRun(390, 844, 'phoneP'));
await step('control groups by touch on a phone held sideways (844x390): chips 1-4, the "more" chip opens 5-9 and 0, chip 7 saves, then shows inline and recalls in one tap', () => groupsTouchRun(844, 390, 'phoneL'));
/** the chips where they wrap to two or three rows, with groups filled, a tip at home, two chat lines and the chat input
 *  shown: none of those may cover a chip (the review of the ten chips: the old single row sat below them) */
async function groupsClearRun(kind, width, height) {
  if (kind === 'touch') await bootTouch(width, height);
  else {
    await chrome.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await chrome.send('Page.navigate', { url: 'about:blank' });
    await sleep(300);
    await open('#debug');
    await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
    await js(`(() => { const R = window.__rift; R.SK.rows = null; R.openSkirmish(); R.startSkirmish(); })()`);
    await waitFor('window.__rift.S.session && window.__rift.S.session.game.tick > 20 && !document.getElementById("hud").hidden', 15000, 'skirmish');
  }
  try {
    await js(`(() => { const ui = ${U}, ids = ${workersJS}.map(e => e.id); ui.setSelection(ids.slice(0, 2)); for (const n of [1, 5, 0]) ui.groupSet(n); ui.setSelection(ids);
      const t = document.getElementById('tipSlot'); t.innerHTML = '<b>Tip</b> Select units and press Ctrl+1 to make a control group, then press 1 to select it again.'; t.hidden = false;
      const c = document.getElementById('chatWrap'); c.hidden = false; document.getElementById('chatForm').hidden = false;
      document.getElementById('chatLog').innerHTML = '<div><b>Alex:</b> push the north ramp with everything you have got</div><div><b>Sam:</b> ok, on my way with the second group</div>'; })()`);
    await sleep(500);
    const r = await js(`(() => { const R = (e) => { if (!e || e.hidden) return null; const b = e.getBoundingClientRect(); return b.width && b.height ? b : null; };
      const ov = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
      const chips = [...document.querySelectorAll('#groups .grp')].map((e) => [e.id, R(e)]).filter(([, b]) => b);
      const bad = [];
      for (const id of ['tipSlot', 'chatLog', 'chatInput', 'commsStack']) { const b = R(document.getElementById(id)); if (!b) continue;
        const hit = chips.filter(([, c]) => ov(b, c)).map(([n]) => n); if (hit.length) bad.push(id + ' over ' + hit.join(',')); }
      return { bad, rows: new Set(chips.map(([, c]) => Math.round(c.top))).size, lay: document.documentElement.dataset.layout, tipIn: document.getElementById('tipSlot').parentElement.id }; })()`);
    console.log(`    ${kind} ${width}x${height} ${r.lay}: ${r.rows} chip rows, tip in #${r.tipIn}`);
    await shot(`groups-clear-${kind}-${width}x${height}`);
    if (r.bad.length) throw new Error(`${kind} ${width}x${height}: ${r.bad.join('; ')}`);
  } finally {
    await js(`(() => { document.getElementById('tipSlot').hidden = true; document.getElementById('chatWrap').hidden = true; document.getElementById('chatForm').hidden = true; document.getElementById('chatLog').innerHTML = ''; })()`).catch(() => {});
    if (kind === 'touch') await endTouch();
    else {
      await chrome.send('Emulation.clearDeviceMetricsOverride');
      await js('window.__rift && window.__rift.S.ui && document.getElementById("menuQuit").click()').catch(() => {});
    }
  }
}
await step('control-group chips in two or three rows stay clear of the tip, the radio and the chat: desktop 960x1000 and 800x600, iPad 1080x810 and 1024x1366 (desk), 820x1180 and 700x1000 (compact)', async () => {
  for (const [kind, w, h] of [['mouse', 960, 1000], ['mouse', 800, 600], ['touch', 1080, 810], ['touch', 1024, 1366], ['touch', 820, 1180], ['touch', 700, 1000]]) await groupsClearRun(kind, w, h);
});

// ---------------------------------------------------------------- salvage and the wall-in warning (docs/DESIGN.md 2.2)
const alertSays = (re) => js(`[...document.querySelectorAll('#alerts .alert'), document.querySelector('#stripMsg span')].some(a => a && ${re}.test(a.textContent))`);
await step('salvage by keyboard and mouse (X X, Stop, a click pair), the wall-in warning and the walled-in tip (Ashen Crossing)', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 850, deviceScaleFactor: 1, mobile: false });
  const S = 'window.__rift.S', G = `${S}.session.game`, UI = `${S}.ui`;
  const me = `${G}.players[${S}.session.seat]`;
  const mine = (t) => `${G}.ents.filter(e => !e.dead && e.owner === ${S}.session.seat && e.t === '${t}')`;
  const press = async (sel) => { const r = await rectOf(sel); if (!r) throw new Error(`no ${sel}`); await mouse('mouseMoved', r[0], r[1]); await mouse('mousePressed', r[0], r[1]); await mouse('mouseReleased', r[0], r[1]); await sleep(120); };
  try {
    await chrome.send('Page.navigate', { url: 'about:blank' });
    await sleep(300);
    await open('#debug');
    await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
    await js(`localStorage.setItem('rift.faction', 'forge'); localStorage.setItem('rift.map', 'crossing')`);
    await js(`(() => { const R = window.__rift; R.SK.rows = null; R.SK.map = 'crossing'; R.openSkirmish(); R.startSkirmish(); })()`);
    await waitFor(`${S}.session && ${G}.tick > 20 && !document.getElementById("hud").hidden`, 15000, 'skirmish on Ashen Crossing');
    await js(`(() => { const g = ${G}; for (const p of g.players) if (p.seat !== ${S}.session.seat) p.ai = null; ${me}.ore = 5000; ${me}.have.f_supply = 1;
      window.__sent = []; const s0 = ${S}.session.send.bind(${S}.session); ${S}.session.send = (c) => { window.__sent.push(c); s0(c); }; })()`);
    // the wall-in warning: a Barracks spot that seals the main (its exit is a diagonal gap), found by the UI's own check
    const spot = await js(`(() => { const ui = ${UI}, h = ${hubJS}; ui.setSelection(${workersJS}.map(e => e.id));
      for (let r = 4; r < 18; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = h.tx + dx, ty = h.ty + dy; if (ui.ghostAtTile('f_barracks', tx, ty).ok && ui.ghostWall('f_barracks', tx, ty)) { ui.centerOn((tx + 1.5) * 256, (ty + 1.5) * 256); return [tx, ty]; } } return null; })()`);
    if (!spot) throw new Error('no Barracks spot walls the main in');
    await key('b');
    await sleep(100);
    await key('b');
    await waitFor(`${UI}.mode && ${UI}.mode.type === 'f_barracks'`, 2000, 'Barracks placement');
    const gp = await js(`${UI}.toScreen((${spot[0]} + 1.5) * 256, (${spot[1]} + 1.5) * 256)`);
    await mouse('mouseMoved', gp[0], gp[1]);
    await sleep(250);
    const free = await js(`(() => { const ui = ${UI}, h = ${hubJS}; return ui.ghostWall('f_barracks', h.tx + 6, h.ty) || ui.ghostWall('f_barracks', h.tx, h.ty + 6); })()`);
    if (free) throw new Error('a Barracks next to the hub warned too');
    await shot('wallin-ghost');
    await mouse('mousePressed', gp[0], gp[1]);
    await mouse('mouseReleased', gp[0], gp[1]);
    await sleep(300);
    if (await js(`window.__sent.some(c => c.t === 'build')`)) throw new Error('the first click on a wall-in spot built');
    if (!(await alertSays('/This blocks your base exit/'))) throw new Error('no wall-in message');
    // leaving the placement forgets the refusal: back in, the first click on the spot is refused again
    await key('Escape');
    await waitFor(`!${UI}.mode`, 2000, 'placement left');
    await key('b');
    await sleep(100);
    await key('b');
    await waitFor(`${UI}.mode && ${UI}.mode.type === 'f_barracks'`, 2000, 'Barracks placement again');
    await mouse('mouseMoved', gp[0] + 1, gp[1]);
    await mouse('mouseMoved', gp[0], gp[1]);
    await sleep(250);
    await mouse('mousePressed', gp[0], gp[1]);
    await mouse('mouseReleased', gp[0], gp[1]);
    await sleep(300);
    if (await js(`window.__sent.some(c => c.t === 'build')`)) throw new Error('after Escape, one click on the wall-in spot built');
    await mouse('mousePressed', gp[0], gp[1]);
    await mouse('mouseReleased', gp[0], gp[1]);
    await waitFor(`window.__sent.some(c => c.t === 'build' && c.type === 'f_barracks' && c.tx === ${spot[0]} && c.ty === ${spot[1]})`, 2000, 'the second click builds anyway');
    // the walled-in tip: riflemen inside the sealed main ordered out
    await js(`${S}.session.speed = 8`);
    await waitFor(`${mine('f_barracks')}.length === 1`, 20000, 'the Barracks site');
    await js(`(() => { const h = ${hubJS}; ${S}.session.system({ t: 'spawn', seat: ${S}.session.seat, type: 'f_rifle', n: 2, tx: h.tx + 2, ty: h.ty + 6 }); })()`);
    await waitFor(`${mine('f_rifle')}.length === 2`, 3000, 'two riflemen');
    await js(`(() => { const g = ${G}, ui = ${UI}; ui.send({ t: 'move', ids: ${mine('f_rifle')}.map(e => e.id), x: (g.map.w >> 1) * 256, y: (g.map.h >> 1) * 256 }); })()`);
    await sleep(200);
    if (!(await alertSays('/Your base is walled in\\. Select a structure and use Salvage\\./'))) throw new Error('no walled-in tip');
    // the Barracks finishes; select it: X arms (no command), X again dismantles; the countdown shows on the structure
    await waitFor(`${mine('f_barracks')}.some(b => b.done)`, 40000, 'the Barracks finished');
    await js(`(() => { ${S}.session.speed = 1; const b = ${mine('f_barracks')}[0]; ${UI}.setSelection([b.id]); ${UI}.centerOn(b.x, b.y); window.__sent.length = 0; })()`);
    await sleep(250);
    const s13 = '#card .cmd[data-i="13"]';
    if (!(await js(`/♻/.test(document.querySelector('${s13}').textContent)`))) throw new Error('no Salvage button in slot 13');
    await key('x');
    await sleep(200);
    if (!(await js(`document.querySelector('${s13}').classList.contains('confirm')`))) throw new Error('the first X did not ask to confirm');
    if (await js(`window.__sent.some(c => c.t === 'salvage')`)) throw new Error('one X salvaged');
    if (!(await alertSays('/Dismantle Barracks in 5 s: \\+75 ore\\. Press X or click again to confirm\\./'))) throw new Error('no confirm message with the refund');
    // armed for the Barracks; select the hub: disarmed, so one X there only arms it (and shows what the hub costs)
    await js(`${UI}.setSelection([${hubJS}.id])`);
    await sleep(200);
    if (await js(`document.querySelector('${s13}').classList.contains('confirm')`)) throw new Error('the confirm carried over to the hub');
    if (await alertSays('/Dismantle Barracks in 5 s/')) throw new Error('the Barracks confirm message stayed');
    await key('x');
    await sleep(200);
    if (await js(`window.__sent.some(c => c.t === 'salvage')`)) throw new Error('one X after a reselect salvaged');
    if (!(await alertSays('/main base/'))) throw new Error('no hub confirm message');
    await js(`(() => { const b = ${mine('f_barracks')}[0]; ${UI}.setSelection([b.id]); })()`);
    await sleep(200);
    await key('x');
    await sleep(200);
    if (await js(`window.__sent.some(c => c.t === 'salvage')`)) throw new Error('one X back on the Barracks salvaged');
    await key('x');
    await waitFor(`${mine('f_barracks')}[0].salv > 0`, 2000, 'X X dismantles');
    if (!(await js(`window.__sent.filter(c => c.t === 'salvage').every(c => c.on === true)`))) throw new Error(`start sent ${JSON.stringify(await js('window.__sent'))}`);
    // the confirming press takes back "Press X ... to confirm" (pressing again would now stop it)
    await sleep(200);
    if (await alertSays('/to confirm/')) throw new Error('the confirm message stayed after confirming');
    if (!(await alertSays('/Dismantling Barracks: 5 s/'))) throw new Error('no dismantling message');
    await sleep(1000);
    await shot('salvage-forge-countdown');
    // Stop takes one click; the Barracks stays
    if (!(await js(`/Stop dismantling/.test(${UI}.hud.slots[13].name)`))) throw new Error('no Stop button while dismantling');
    await press(s13);
    await waitFor(`${mine('f_barracks')}[0].salv === 0`, 2000, 'Stop by a click');
    if (await js(`window.__sent.filter(c => c.t === 'salvage').at(-1).on !== false`)) throw new Error('Stop did not send on: false');
    // a click pair: the first arms, the second dismantles; 5 s later it is gone and half its cost is back
    const ore0 = await js(`${me}.ore`);
    await press(s13);
    if (await js(`${mine('f_barracks')}[0].salv`)) throw new Error('one click dismantled');
    await press(s13);
    await waitFor(`${mine('f_barracks')}[0] && ${mine('f_barracks')}[0].salv > 0`, 2000, 'two clicks dismantle');
    await waitFor(`${mine('f_barracks')}.length === 0`, 9000, 'the Barracks is gone');
    const got = (await js(`${me}.ore`)) - ore0;
    if (got < 75) throw new Error(`refund ${got}`);
    if (!(await alertSays('/Barracks dismantled: \\+75 ore/'))) throw new Error('no dismantled message');
    await shot('salvage-forge-done');
    // the hub alone: Salvage is locked, and says why
    await js(`${UI}.setSelection([${hubJS}.id])`);
    await sleep(200);
    if (!(await js(`document.querySelector('${s13}').classList.contains('locked') && ${UI}.hud.slots[13].why === 'Cannot salvage your last structure'`))) throw new Error('the last structure is not locked');
  } finally {
    await chrome.send('Emulation.clearDeviceMetricsOverride');
    await js('window.__rift && window.__rift.S.ui && document.getElementById("menuQuit").click()').catch(() => {});
  }
});
// ---------------------------------------------------------------- Rift Pulse (docs/DESIGN.md 2.2.2)
await step('pulse (Rift Pulse): P P on the hub spends 5000 ore, dots on the minimap and on unseen ground, a second cast refused', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 850, deviceScaleFactor: 1, mobile: false });
  const S = 'window.__rift.S', G = `${S}.session.game`, UI = `${S}.ui`;
  const me = `${G}.players[${S}.session.seat]`;
  const s12 = '#card .cmd[data-i="12"]';
  try {
    await chrome.send('Page.navigate', { url: 'about:blank' });
    await sleep(300);
    await open('#debug');
    await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
    await js(`localStorage.setItem('rift.faction', 'forge'); localStorage.setItem('rift.map', 'duel')`);
    await js(`(() => { const R = window.__rift; R.SK.rows = null; R.SK.map = 'duel'; R.openSkirmish(); R.startSkirmish(); })()`);
    await waitFor(`${S}.session && ${G}.tick > 20 && !document.getElementById("hud").hidden`, 15000, 'skirmish on Ember Basin');
    await js(`(() => { const g = ${G}; for (const p of g.players) if (p.seat !== ${S}.session.seat) p.ai = null;
      window.__sent = []; const s0 = ${S}.session.send.bind(${S}.session); ${S}.session.send = (c) => { window.__sent.push(c); s0(c); }; })()`);
    // too little ore: the button is there but locked, with the reason
    await js(`(() => { ${me}.ore = 100; const h = ${hubJS}; ${UI}.setSelection([h.id]); ${UI}.centerOn(h.x, h.y); })()`);
    await sleep(300);
    if (!(await js(`!!document.querySelector('${s12} img') && ${UI}.hud.slots[12].name === 'Rift Pulse' && document.querySelector('${s12} kbd').textContent === 'P'`))) throw new Error('no Rift Pulse button (slot 12, P) on the hub card');
    if (!(await js(`document.querySelector('${s12}').classList.contains('locked') && ${UI}.hud.slots[12].why === 'Not enough ore (5000)'`))) throw new Error('not locked without the ore');
    if (!(await js(`/5000/.test(document.querySelector('${s12} .cost').textContent)`))) throw new Error('no cost on the button');
    // the ore (test shortcut, as the other steps): P arms only, P again casts
    await js(`${me}.ore = 6000`);
    await sleep(300);
    if (await js(`document.querySelector('${s12}').classList.contains('locked')`)) throw new Error('still locked with 6000 ore');
    const ore0 = await js(`${me}.ore`);
    await key('p');
    await sleep(200);
    if (!(await js(`document.querySelector('${s12}').classList.contains('confirm')`))) throw new Error('the first P did not ask to confirm');
    if (await js(`window.__sent.some(c => c.t === 'pulse')`)) throw new Error('one P cast the pulse');
    if (!(await alertSays('/Press P again to pulse for 5000 ore/'))) throw new Error('no "press again" message');
    await key('p');
    await waitFor(`${me}.pulseUntil > ${G}.tick`, 3000, 'P P casts (pulseUntil set)');
    const spent = ore0 - (await js(`${me}.ore`));
    if (spent < 4900 || spent > 5000) throw new Error(`ore went down by ${spent}`);
    const st = await js(`[${me}.pulseUntil - ${G}.tick, ${me}.pulseReady - ${G}.tick]`);
    if (st[0] < 150 || st[0] > 200 || st[1] < 550 || st[1] > 600) throw new Error(`pulseUntil/pulseReady ahead by ${st}`);
    if (!(await alertSays('/Rift Pulse: enemy positions revealed for 10 s/'))) throw new Error('no reveal message');
    // the minimap shows dots; on the map they show at the enemy base, which this side cannot see
    await sleep(300);
    const mini = await js(`${UI}.renderer.pulseStat.mini`);
    if (!(mini > 5)) throw new Error(`minimap pulse dots: ${mini}`);
    await js(`(() => { const g = ${G}; const en = g.ents.find(e => !e.dead && e.owner >= 0 && e.owner !== ${S}.session.seat && window.__rift.TYPES[e.t].tags.includes('hub')); ${UI}.setSelection([]); ${UI}.centerOn(en.x, en.y); window.__en = en.id; })()`);
    await sleep(300);
    const vis = await js(`(() => { const e = ${G}.byId.get(window.__en); return ${UI}.vision.visibleAt(e.x, e.y); })()`);
    if (vis) throw new Error('the enemy hub is in sight: no fog to test the map markers');
    const map = await js(`${UI}.renderer.pulseStat.map`);
    if (!(map > 4)) throw new Error(`map pulse markers: ${map}`);
    await shot('pulse-map');
    // a second cast at once: the button is locked (no command), and a command sent anyway is refused by the simulation
    await js(`(() => { const h = ${hubJS}; ${UI}.setSelection([h.id]); ${UI}.centerOn(h.x, h.y); window.__sent.length = 0; })()`);
    await sleep(300);
    const ore1 = await js(`${me}.ore`), ready1 = await js(`${me}.pulseReady`);
    await key('p');
    await sleep(150);
    await key('p');
    await sleep(200);
    if (await js(`window.__sent.some(c => c.t === 'pulse')`)) throw new Error('the locked button sent a pulse');
    if (!(await alertSays('/Rift Pulse active: \\d+ s left/'))) throw new Error('no "active" reason');
    await js(`${me}.ore += 6000; ${S}.session.send({ t: 'pulse', id: ${hubJS}.id })`);
    await sleep(400);
    if ((await js(`${me}.ore`)) < ore1 + 6000 - 100 || (await js(`${me}.pulseReady`)) !== ready1) throw new Error('a second cast went through');
    await shot('pulse-refused');
  } finally {
    await chrome.send('Emulation.clearDeviceMetricsOverride');
    await js('window.__rift && window.__rift.S.ui && document.getElementById("menuQuit").click()').catch(() => {});
  }
});
// ---------------------------------------------------------------- Patrol and Guard (docs/AUTOMATION.md 2, 6)
/** a screen point on open ground near world point (wx, wy), dx/dy tiles away, with nothing under it to pick */
const groundNear = (dx, dy) => js(`(() => { const ui = ${U}, h = ${hubJS}; const v = ui.viewRect();
  for (let r = 0; r < 6; r++) for (let k = -r; k <= r; k++) { const wx = h.x + (${dx} + k) * 256, wy = h.y + (${dy} + r) * 256; const [x, y] = ui.toScreen(wx, wy);
    if (x < v.left + 40 || x > v.right - 40 || y < v.top + 40 || y > v.bottom - 40) continue;
    const el = document.elementFromPoint(x, y); if (el && el.id === 'game' && !ui.pick(x, y, 'touch') && !ui.pick(x, y)) return [x, y]; }
  return null; })()`);
const patrolSent = (pred) => `window.__sent.some(c => c.t === 'patrol' && ${pred})`;
await step('patrol and guard by keyboard and mouse (AUTOMATION.md 6.1): P and a click, Shift-clicks make a 3-point route, P on the hub guards and the Engineer repairs it, Esc and a right click, the status line, Alt shows every route, F2 skips patrols', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 850, deviceScaleFactor: 1, mobile: false });
  const S = 'window.__rift.S', G = `${S}.session.game`, UI = `${S}.ui`;
  try {
    await chrome.send('Page.navigate', { url: 'about:blank' });
    await sleep(300);
    await open('#debug');
    await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
    await js(`localStorage.setItem('rift.faction', 'forge'); localStorage.setItem('rift.map', 'duel')`);
    await js(`(() => { const R = window.__rift; R.SK.rows = null; R.SK.map = 'duel'; R.SK.tech = 'classic'; R.openSkirmish(); R.startSkirmish(); })()`);
    await waitFor(`${S}.session && ${G}.tick > 20 && !document.getElementById("hud").hidden`, 15000, 'skirmish on Ember Basin');
    await js(`(() => { const g = ${G}; for (const p of g.players) if (p.seat !== ${S}.session.seat) p.ai = null;
      window.__sent = []; const s0 = ${S}.session.send.bind(${S}.session); ${S}.session.send = (c) => { window.__sent.push(c); s0(c); }; })()`);
    await js(`(() => { const ws = ${workersJS}, h = ${hubJS}; ${UI}.setSelection(ws.slice(0, 2).map(e => e.id)); ${UI}.centerOn(h.x + 3 * 256, h.y + 3 * 256); })()`);
    await sleep(300);
    if (!(await js(`${UI}.hud.slots[8] && ${UI}.hud.slots[8].name === 'Patrol' && document.querySelector('#card .cmd[data-i="8"] kbd').textContent === 'P' && !!document.querySelector('#card .cmd[data-i="8"] img')`))) throw new Error('no Patrol button (slot 8, P, an icon) on the Engineers card');
    // P and one click: a 2-point route from the group to the point, the mode ends
    const a = await groundNear(7, 2);
    if (!a) throw new Error('no free ground');
    await key('p');
    await waitFor(`${UI}.mode && ${UI}.mode.k === 'patrol'`, 2000, 'P arms Patrol');
    if (!(await alertSays('/Patrol: click points \\(Shift adds more\\)/'))) throw new Error('no Patrol line');
    await mouse('mouseMoved', a[0], a[1]);
    await sleep(80);
    if (!/^url\("?data:image\/png/.test(await js(`${UI}.canvas.style.cursor`))) throw new Error(`cursor ${await js(`${UI}.canvas.style.cursor`)}`);
    await mouse('mousePressed', a[0], a[1]);
    await mouse('mouseReleased', a[0], a[1]);
    await waitFor(`${patrolSent('!c.add && !c.q && c.ids.length === 2')}`, 2000, 'patrol sent');
    if (await js(`${UI}.mode`)) throw new Error('the mode stayed armed after one click');
    // Shift held: three clicks make the route (a new route of 3 points after the group's centre), releasing Shift ends it
    const b = await groundNear(2, 7), c = await groundNear(-4, 6);
    await js('window.__sent.length = 0');
    await key('p');
    await waitFor(`${UI}.mode && ${UI}.mode.k === 'patrol'`, 2000, 'P arms Patrol again');
    await chrome.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Shift', modifiers: 8 });
    for (const p of [b, c, a]) {
      await mouse('mouseMoved', p[0], p[1], 'left', { modifiers: 8 });
      await mouse('mousePressed', p[0], p[1], 'left', { modifiers: 8 });
      await mouse('mouseReleased', p[0], p[1], 'left', { modifiers: 8 });
      await sleep(80);
    }
    if (!(await js(`${UI}.mode && ${UI}.mode.k === 'patrol' && ${UI}.mode.pts === 4`))) throw new Error(`Shift-clicks: mode ${JSON.stringify(await js(`${UI}.mode`))}`);
    await chrome.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Shift' });
    await waitFor(`!${UI}.mode`, 2000, 'releasing Shift ends the route');
    const sent = await js(`window.__sent.filter(c => c.t === 'patrol').map(c => (c.q ? 'q' : '') + (c.add ? 'add' : 'new'))`);
    if (sent.join() !== 'qnew,add,add') throw new Error(`sent ${sent}`);
    await waitFor(`(() => { const w = ${workersJS}[0]; const o = w.orders.find(o => o.k === 'patrol'); const R = o && ${G}.players[${S}.session.seat].routes[o.gid]; return R && R.pts.length === 4; })()`, 3000, 'a 4-point route in the game');
    // the status line on the unit card
    await js(`${UI}.setSelection([${workersJS}[0].id])`);
    await waitFor(`/Patrol · 4 points · /.test(document.getElementById('panel').textContent)`, 3000, 'status line');
    // two patrolling Engineers: the selection panel's drawn loop glyph (not a font character)
    await js(`${UI}.setSelection(${workersJS}.slice(0, 2).map(e => e.id))`);
    await waitFor(`document.querySelectorAll('#panel .mini-unit .ag.patrol svg').length === 2`, 3000, 'the patrol glyphs');
    await js(`${UI}.setSelection([${workersJS}[0].id])`);
    // Guard: the first click on the Command Yard
    await js(`(() => { window.__sent.length = 0; ${UI}.setSelection([${workersJS}[2].id]); })()`);
    await sleep(200);
    await key('p');
    await waitFor(`${UI}.mode && ${UI}.mode.k === 'patrol'`, 2000, 'P arms Patrol on a third Engineer');
    const hs = await js(`(() => { const h = ${hubJS}; return ${UI}.toScreen(h.x, h.y); })()`);
    await mouse('mouseMoved', hs[0], hs[1]);
    await sleep(80);
    await mouse('mousePressed', hs[0], hs[1]);
    await mouse('mouseReleased', hs[0], hs[1]);
    await waitFor(`window.__sent.some(c => c.t === 'guard' && c.target === ${hubJS}.id)`, 2000, 'guard on the Command Yard');
    if (await js(`window.__sent.some(c => c.t === 'patrol')`)) throw new Error('the click on the hub also sent a patrol');
    if (await alertSays('/Patrol: click points/')) throw new Error('the Patrol line stayed after the guard click ended the mode');
    await waitFor(`/Guarding Command Yard · /.test(document.getElementById('panel').textContent)`, 3000, 'guard status line');
    // the guarding Engineer repairs its ward (AUTOMATION.md 2.3, 2.4): a damaged Command Yard, enough ore
    const hp0 = await js(`(() => { const h = ${hubJS}, me = ${G}.players[${S}.session.seat]; me.ore = Math.max(me.ore, 600); h.hp = Math.floor(h.hp * 0.6); return h.hp; })()`);
    await waitFor(`/Guarding Command Yard · repairing/.test(document.getElementById('panel').textContent)`, 6000, 'the guard repairs the Command Yard');
    await waitFor(`${hubJS}.hp > ${hp0}`, 6000, 'the Command Yard gains health');
    // Esc leaves the mode, and so does a right click (without giving an order)
    await key('p');
    await waitFor(`${UI}.mode && ${UI}.mode.k === 'patrol'`, 2000, 'P arms');
    await key('Escape');
    await waitFor(`!${UI}.mode`, 2000, 'Esc disarms');
    await key('p');
    await waitFor(`${UI}.mode && ${UI}.mode.k === 'patrol'`, 2000, 'P arms');
    await js('window.__sent.length = 0');
    await mouse('mouseMoved', a[0], a[1]);
    await mouse('mousePressed', a[0], a[1], 'right');
    await mouse('mouseReleased', a[0], a[1], 'right');
    await waitFor(`!${UI}.mode`, 2000, 'a right click disarms');
    if (await js('window.__sent.length')) throw new Error(`a right click in Patrol mode sent ${JSON.stringify(await js('window.__sent'))}`);
    // Alt with nothing selected: every own route and tether
    await js(`${UI}.setSelection([])`);
    await chrome.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Alt', modifiers: 1 });
    await sleep(300);
    const alt = await js(`${UI}.renderer.routeStat`);
    await shot('patrol-alt');
    await chrome.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Alt' });
    await sleep(300);
    const off = await js(`${UI}.renderer.routeStat`);
    if (!(alt.routes >= 1 && alt.tethers >= 1)) throw new Error(`Alt routes ${JSON.stringify(alt)}`);
    if (off.routes || off.tethers) throw new Error(`routes without Alt or a selection ${JSON.stringify(off)}`);
    // F2 (Army) leaves patrolling units out and says so
    await js(`(() => { const S = ${S}, h = ${hubJS}; S.session.system({ t: 'spawn', seat: S.session.seat, type: 'f_rifle', n: 5, tx: h.tx + 4, ty: h.ty + 6 }); })()`);
    await waitFor(`${G}.ents.filter(e => !e.dead && e.t === 'f_rifle').length === 5`, 3000, 'riflemen');
    await js(`(() => { const rs = ${G}.ents.filter(e => !e.dead && e.t === 'f_rifle'), h = ${hubJS}; ${S}.session.send({ t: 'patrol', ids: rs.slice(0, 2).map(e => e.id), x: h.x + 2560, y: h.y }); })()`);
    await sleep(400);
    await key('F2');
    await waitFor(`${UI}.sel.length === 3`, 2000, 'F2 selects the 3 riflemen not on patrol');
    if (!(await alertSays('/Army: 3 units \\(2 on patrol or guard\\)/'))) throw new Error('no Army count line');
    await shot('patrol-mouse');
  } finally {
    await chrome.send('Emulation.clearDeviceMetricsOverride');
    await js('window.__rift && window.__rift.S.ui && document.getElementById("menuQuit").click()').catch(() => {});
  }
});
/** Patrol and Guard by touch (AUTOMATION.md 6.2, TOUCH.md 3.3, 4.3) on a phone or an iPad */
async function patrolTouchRun(width, height, name) {
  await bootTouch(width, height, [1, 2, 3]);
  try {
    await js(`(() => { const ws = ${workersJS}, h = ${hubJS}; ${U}.setSelection(ws.slice(0, 2).map(e => e.id)); ${U}.centerOn(h.x + 3 * 256, h.y + 3 * 256); })()`);
    await sleep(300);
    const r8 = await rectOf('#card .cmd[data-i="8"]');
    if (!r8 || r8[2] < 44 || r8[3] < 44) throw new Error(`Patrol button ${JSON.stringify(r8)} (44 px at least)`);
    // armed: the mode bar names it; a tap on ground patrols there and the mode ends (Queue off)
    await tapEl('#card .cmd[data-i="8"]');
    await waitFor(`${U}.mode && ${U}.mode.k === 'patrol'`, 2000, 'Patrol armed');
    await sleep(150);
    if (!/^Patrol: tap points · first tap on a friendly guards it/.test(await modeBarText())) throw new Error(`mode bar "${await modeBarText()}"`);
    const a = await groundNear(7, 2);
    if (!a) throw new Error('no free ground');
    await tap(a[0], a[1]);
    await waitFor(`${patrolSent('!c.add && !c.q')}`, 2000, 'patrol by a tap');
    await waitFor(`!${U}.mode`, 2000, 'the mode ends after one tap with Queue off');
    if (!(await alertSays('/Patrol to here/'))) throw new Error('no "Patrol to here"');
    // Queue on: the mode stays armed, every tap adds a numbered point; ✕ ends it
    const b = await groundNear(2, 7), c = await groundNear(-4, 6);
    await js('window.__sent.length = 0');
    await tapEl('#queueBtn');
    await waitFor(`${U}.queue`, 1000, 'Queue on');
    await tapEl('#card .cmd[data-i="8"]');
    await waitFor(`${U}.mode && ${U}.mode.k === 'patrol'`, 2000, 'Patrol armed with Queue');
    for (const p of [b, c, a]) { await tap(p[0], p[1]); await sleep(150); }
    if (!(await js(`${U}.mode && ${U}.mode.k === 'patrol'`))) throw new Error('the mode did not stay armed with Queue on');
    const sent = await js(`window.__sent.filter(c => c.t === 'patrol').map(c => (c.q ? 'q' : '') + (c.add ? 'add' : 'new'))`);
    if (sent.join() !== 'qnew,add,add') throw new Error(`sent ${sent}`);
    await sleep(300);
    const rs = await js(`${U}.renderer.routeStat`);
    if (!(rs.routes >= 1)) throw new Error(`route not drawn ${JSON.stringify(rs)}`);
    await shot(`patrol-touch-${name}`);
    if (name === 'ipad') {
      // Queue off ends the route too (AUTOMATION.md 6.2)
      await tapEl('#queueBtn');
      await waitFor(`!${U}.mode && !${U}.queue`, 2000, 'Queue off ends the route');
    } else {
      await tapEl('#modeX');
      await waitFor(`!${U}.mode`, 2000, '✕ ends the route');
      await tapEl('#clearBtn'); // Queue off (and the selection kept or cleared: set it again below)
      await waitFor(`!${U}.queue`, 1000, 'Queue off');
    }
    // Rings on the rail with nothing selected: every own route (the touch Alt), lit while on
    await js(`${U}.setSelection([])`);
    await sleep(200);
    if (await rectOf('#ringsBtn')) await tapEl('#ringsBtn'); else await js(`${U}.toggleRingsAll()`); // behind ⋯ on a narrow rail
    await sleep(300);
    const rr = await js(`[${U}.renderer.routeStat, document.getElementById('ringsBtn').classList.contains('on')]`);
    if (!(rr[0].routes >= 1) || !rr[1]) throw new Error(`Rings: ${JSON.stringify(rr)}`);
    await js(`${U}.toggleRingsAll()`);
    await sleep(300);
    if ((await js(`${U}.renderer.routeStat`)).routes) throw new Error('routes drawn with Rings off and nothing selected');
    // Guard: the first tap on a friendly (the Command Yard), Queue off
    await js(`(() => { window.__sent.length = 0; ${U}.setSelection([${workersJS}[2].id]); })()`);
    await sleep(200);
    await tapEl('#card .cmd[data-i="8"]');
    await waitFor(`${U}.mode && ${U}.mode.k === 'patrol'`, 2000, 'Patrol armed for a guard');
    const hs = await js(`(() => { const h = ${hubJS}; return ${U}.toScreen(h.x, h.y); })()`);
    await tap(hs[0], hs[1]);
    await waitFor(`window.__sent.some(c => c.t === 'guard' && c.target === ${hubJS}.id)`, 2000, 'guard by a tap on the hub');
    if (!(await alertSays('/Guard Command Yard/'))) throw new Error('no "Guard Command Yard"');
    // hold card on a patrolling Engineer: its status line and Stop patrol
    await sleep(400);
    const w0 = await js(`(() => { const w = ${workersJS}[0]; ${U}.setSelection([w.id]); ${S_PAUSE}; ${U}.centerOn(w.x, w.y); return ${U}.toScreen(w.x, w.y); })()`);
    await sleep(250);
    await hold(w0[0], w0[1], 600);
    await touch('touchEnd', []);
    await sleep(250);
    const hc = await js(`[!document.getElementById('inspect').hidden, document.getElementById('inspect').dataset.kind, [...document.querySelectorAll('#inspect [data-a]')].map(b => b.dataset.a + ':' + b.textContent).join(), document.getElementById('inspect').textContent]`);
    if (!hc[0] || hc[1] !== 'hold' || !/stopPatrol:Stop patrol/.test(hc[2]) || !/Patrol · 4 points/.test(hc[3])) throw new Error(`hold card ${JSON.stringify(hc)}`);
    const sb = await rectOf('#inspect [data-a="stopPatrol"]');
    if (sb[3] < 44) throw new Error(`Stop patrol is ${sb[3]} px high`);
    await shot(`patrol-hold-${name}`);
    await js('window.__sent.length = 0');
    await tapEl('#inspect [data-a="stopPatrol"]');
    await waitFor(`window.__sent.some(c => c.t === 'stop' && c.ids.includes(${workersJS}[0].id))`, 2000, 'Stop patrol sends stop');
    await js('window.__rift.S.session.paused = false');
  } finally {
    await endTouch();
  }
}
const S_PAUSE = 'window.__rift.S.session.paused = true';
await step('touch: Patrol and Guard on a phone (AUTOMATION.md 6.2): the armed mode, one tap, Queue for more points, ✕, Rings shows every route, a tap on the hub guards, the hold card with Stop patrol (phone landscape)', () => patrolTouchRun(844, 390, 'phone'));
await step('touch: Patrol and Guard on a phone held upright (AUTOMATION.md 6.2): the same steps (phone portrait)', () => patrolTouchRun(390, 844, 'phone-portrait'));
await step('touch: Patrol and Guard on an iPad (AUTOMATION.md 6.2): the same by touch, Queue off ends the route (iPad landscape)', () => patrolTouchRun(1180, 820, 'ipad'));
// ---------------------------------------------------------------- casting (Deep Tier M4, docs/ADVANCED.md 8.2, 8.3)
/** two Fitters and four Riflemen of the local seat in front of its hub (the sim's test hooks), the Fitters selected */
const castSetup = () => js(`(() => { const S = window.__rift.S, g = S.session.game, seat = S.session.seat, h = ${hubJS}, T = window.__rift.simTest;
  const at = (dx, dy) => [h.x + dx * 256, h.y + dy * 256];
  const fs = [0, 1].map((k) => T.spawnUnit(g, 'f_fitter', seat, ...at(3 + k, 3)));
  const rs = [0, 1, 2, 3].map((k) => T.spawnUnit(g, 'f_rifle', seat, ...at(6 + (k % 2), 4 + Math.floor(k / 2))));
  for (const e of fs.concat(rs)) e.orders.push({ k: 'hold' });
  T.recount(g);
  S.ui.setSelection(fs.map((e) => e.id));
  S.ui.centerOn(h.x + 5 * 256, h.y + 4 * 256);
  return { fs: fs.map((e) => e.id), rs: rs.map((e) => e.id), r: at(6.5, 4.5) }; })()`);
const castSent = (pred = 'true') => `window.__sent.some(c => c.t === 'cast' && c.ab === 'brace' && ${pred})`;
await step('cast by keyboard and mouse (ADVANCED.md 8.2): Q arms Brace, the mode bar, the aim ring with its caster and the units it covers, a click casts, the Fitter walks in, winds up and braces the squad; right click and Esc cancel', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 850, deviceScaleFactor: 1, mobile: false });
  const S = 'window.__rift.S', G = `${S}.session.game`, UI = `${S}.ui`;
  try {
    await chrome.send('Page.navigate', { url: 'about:blank' });
    await sleep(300);
    await open('#debug');
    await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
    await js(`localStorage.setItem('rift.faction', 'forge'); localStorage.setItem('rift.map', 'duel')`);
    await js(`(() => { const R = window.__rift; R.SK.rows = null; R.SK.map = 'duel'; R.SK.tech = 'deep'; R.openSkirmish(); R.startSkirmish(); })()`);
    await waitFor(`${S}.session && ${G}.tick > 20 && !document.getElementById("hud").hidden`, 15000, 'Deep Tier skirmish');
    await js(`(() => { const g = ${G}; for (const p of g.players) if (p.seat !== ${S}.session.seat) p.ai = null;
      window.__sent = []; const s0 = ${S}.session.send.bind(${S}.session); ${S}.session.send = (c) => { window.__sent.push(c); s0(c); }; })()`);
    const set = await castSetup();
    await sleep(400);
    const face = await js(`(() => { const s = ${UI}.hud.slots[5], b = document.querySelector('#card .cmd[data-i="5"]'); return s && b ? [s.name, b.querySelector('kbd').textContent, !!b.querySelector('img'), (b.querySelector('.cost .en') || {}).textContent, b.classList.contains('locked')] : null; })()`);
    if (!face || face[0] !== 'Brace' || face[1] !== 'Q' || !face[2] || face[3] !== '75') throw new Error(`Brace button ${JSON.stringify(face)}`);
    // the energy line on the info panel of one Fitter
    await js(`${UI}.setSelection([${set.fs[0]}])`);
    await waitFor(`/Energy 75 \\/ 150/.test(document.getElementById('panel').textContent) && /Weld:/.test(document.getElementById('panel').textContent)`, 3000, 'energy and the Weld trait line');
    await js(`${UI}.setSelection(${JSON.stringify(set.fs)})`);
    await sleep(200);
    // Q arms; the mode bar shows on the desktop too
    await key('q');
    await waitFor(`${UI}.mode && ${UI}.mode.k === 'cast' && ${UI}.mode.ab === 'brace'`, 2000, 'Q arms Brace');
    await waitFor(`!document.getElementById('modeBar').hidden && document.getElementById('modeText').textContent === 'Brace: click a point'`, 2000, 'the mode bar line');
    const p = await js(`${UI}.toScreen(${set.r[0]}, ${set.r[1]})`);
    await mouse('mouseMoved', p[0], p[1]);
    await sleep(250);
    const aim = await js(`${UI}.aimStat`);
    if (!aim || !aim.caster || aim.hits < 4) throw new Error(`aim ${JSON.stringify(aim)}`);
    await shot('cast-mouse-aim');
    // right click cancels (no smart order)
    await mouse('mousePressed', p[0], p[1], 'right');
    await mouse('mouseReleased', p[0], p[1], 'right');
    await waitFor(`!${UI}.mode`, 2000, 'right click cancels');
    if (await js(`window.__sent.some(c => c.t === 'smart' || c.t === 'cast')`)) throw new Error('the right click gave an order');
    // Esc cancels
    await key('q');
    await waitFor(`${UI}.mode && ${UI}.mode.k === 'cast'`, 2000, 'Q again');
    await key('Escape');
    await waitFor(`!${UI}.mode`, 2000, 'Esc cancels');
    // a click casts: one command with both Fitters, the mode ends; the nearer one walks in, winds up and braces
    await key('q');
    await waitFor(`${UI}.mode && ${UI}.mode.k === 'cast'`, 2000, 'Q once more');
    await mouse('mouseMoved', p[0], p[1]);
    await mouse('mousePressed', p[0], p[1]);
    await mouse('mouseReleased', p[0], p[1]);
    await waitFor(castSent(`c.ids.length === 2 && !c.q`), 2000, 'cast sent');
    if (await js(`${UI}.mode`)) throw new Error('the mode stayed armed after a click');
    await waitFor(`${G}.ents.filter(e => ${JSON.stringify(set.rs)}.includes(e.id)).every(e => e.braceUntil > ${G}.tick)`, 8000, 'the squad is braced');
    await sleep(300);
    const cs = await js(`${UI}.renderer.castStat`);
    if (!cs || cs.statuses < 4) throw new Error(`status overlays ${JSON.stringify(cs)}`);
    await shot('cast-mouse-braced');
    // the energy is spent: the button waits with the sim's reason
    await waitFor(`${UI}.hud.slots[5] && ${UI}.hud.slots[5].disabled === false`, 2000, 'the other Fitter can still cast');
    // Shift+click casts with the next ready caster (q: true) and keeps the spell armed; then nobody can cast: the
    // button shows the sim's reason
    await key('q');
    await waitFor(`${UI}.mode && ${UI}.mode.k === 'cast'`, 2000, 'Q for the second Fitter');
    const p2 = await js(`${UI}.toScreen(${set.r[0]} - 2 * 256, ${set.r[1]})`);
    await mouse('mouseMoved', p2[0], p2[1], 'none', { modifiers: 8 });
    await mouse('mousePressed', p2[0], p2[1], 'left', { modifiers: 8 });
    await mouse('mouseReleased', p2[0], p2[1], 'left', { modifiers: 8 });
    await waitFor(castSent(`c.q === true`), 2000, 'a Shift cast (queued)');
    if (!(await js(`${UI}.mode && ${UI}.mode.k === 'cast'`))) throw new Error('Shift did not keep the spell armed');
    await key('Escape');
    await waitFor(`${UI}.hud.slots[5] && ${UI}.hud.slots[5].disabled && /^Needs 75 energy/.test(${UI}.hud.slots[5].why)`, 8000, 'no energy left: the reason on the button');
  } finally {
    await chrome.send('Emulation.clearDeviceMetricsOverride');
    await js('window.__rift && window.__rift.S.ui && document.getElementById("menuQuit").click()').catch(() => {});
  }
});
async function castTouchRun(width, height, name) {
  await bootTouch(width, height, [1, 2, 3], 'duel', 'deep');
  try {
    const set = await castSetup();
    await sleep(400);
    const r5 = await rectOf('#card .cmd[data-i="5"]');
    if (!r5 || r5[2] < 44 || r5[3] < 44) throw new Error(`Brace button ${JSON.stringify(r5)} (44 px at least)`);
    await tapEl('#card .cmd[data-i="5"]');
    await waitFor(`${U}.mode && ${U}.mode.k === 'cast' && ${U}.mode.ab === 'brace'`, 2000, 'Brace armed');
    await sleep(150);
    if ((await modeBarText()) !== 'Brace: tap a point') throw new Error(`mode bar "${await modeBarText()}"`);
    // the first tap places the ring: nothing is sent
    const p = await js(`${U}.toScreen(${set.r[0]}, ${set.r[1]})`);
    await tap(p[0], p[1]);
    await sleep(150);
    if (await js(castSent())) throw new Error('the first tap cast');
    if (!(await js(`${U}.mode && ${U}.mode.pt`))) throw new Error('no ring after the first tap');
    if ((await modeBarText()) !== 'Brace: tap inside the ring to cast') throw new Error(`mode bar "${await modeBarText()}"`);
    const aim = await js(`${U}.aimStat`);
    if (!aim || !aim.pinned || aim.hits < 4) throw new Error(`aim ${JSON.stringify(aim)}`);
    await shot(`cast-touch-ring-${name}`);
    // a tap outside moves the ring; a tap inside casts there (at the ring's centre), the mode ends
    const q = await js(`${U}.toScreen(${set.r[0]} - 5 * 256, ${set.r[1]} + 2 * 256)`);
    await tap(q[0], q[1]);
    await sleep(150);
    if (await js(castSent())) throw new Error('a tap outside the ring cast');
    const moved = await js(`${U}.mode.pt`);
    await tap(q[0] + 6, q[1] - 4);
    await waitFor(castSent(`c.x === ${moved.x} && c.y === ${moved.y}`), 2000, 'the second tap inside casts at the ring');
    await waitFor(`!${U}.mode`, 2000, 'the mode ends');
    // ✕ cancels an armed cast
    await waitFor(`${U}.hud.slots[5] && !${U}.hud.slots[5].disabled`, 3000, 'the other Fitter is ready');
    await tapEl('#card .cmd[data-i="5"]');
    await waitFor(`${U}.mode && ${U}.mode.k === 'cast'`, 2000, 'armed again');
    await tap(p[0], p[1]);
    await sleep(100);
    await tapEl('#modeX');
    await waitFor(`!${U}.mode`, 2000, '✕ cancels');
    if ((await js(`window.__sent.filter(c => c.t === 'cast').length`)) !== 1) throw new Error('✕ sent a cast');
    // the minimap never casts in one tap: it places the ring there and centres the view; the tap inside casts
    await tapEl('#card .cmd[data-i="5"]');
    await waitFor(`${U}.mode && ${U}.mode.k === 'cast'`, 2000, 'armed for the minimap');
    const mm = await js(`(() => { const ui = ${U}, mm = document.getElementById('minimap'), r = mm.getBoundingClientRect(), k = ui.hud.mk;
      const tx = ${set.r[0]} / 256, ty = ${set.r[1]} / 256;
      return [r.left + (k.ox + tx * k.k) * r.width / mm.width, r.top + (k.oy + ty * k.k) * r.height / mm.height]; })()`);
    await tap(mm[0], mm[1]);
    await sleep(200);
    if ((await js(`window.__sent.filter(c => c.t === 'cast').length`)) !== 1) throw new Error('a minimap tap cast');
    const mpt = await js(`${U}.mode && ${U}.mode.pt`);
    if (!mpt) throw new Error('no ring after the minimap tap');
    if ((await modeBarText()) !== 'Brace: tap inside the ring to cast') throw new Error(`mode bar after the minimap "${await modeBarText()}"`);
    const mp = await js(`${U}.toScreen(${mpt.x}, ${mpt.y})`);
    await tap(mp[0], mp[1]);
    await waitFor(castSent(`c.x === ${mpt.x} && c.y === ${mpt.y}`), 2000, 'the tap inside the minimap ring casts');
  } finally {
    await endTouch();
  }
}
await step('touch: cast on a phone (ADVANCED.md 8.3): the Brace button, the first tap places the ring with its highlights, a tap outside moves it, a tap inside casts, ✕ cancels, a minimap tap only places the ring (phone landscape)', () => castTouchRun(844, 390, 'phone'));
await step('touch: cast on a phone held upright (ADVANCED.md 8.3): the same steps (phone portrait)', () => castTouchRun(390, 844, 'phone-portrait'));
await step('touch: cast on an iPad (ADVANCED.md 8.3): the same steps (iPad landscape)', () => castTouchRun(1180, 820, 'ipad'));

// ---------------------------------------------------------------- Chapter 2's Proving (CHAPTER2.md C3: the #debug hook until C4)
/** The Proving's tutorial table in the real panel: Continue, select a Fitter, arm Brace, aim it (two taps on touch). */
async function provingRun(touchUI, { size = [844, 390], start = null, end = 'home' } = {}) {
  const T = 'window.__rift.S.tut', G = 'window.__rift.S.session.game';
  if (touchUI) {
    await chrome.send('Emulation.setDeviceMetricsOverride', { width: size[0], height: size[1], deviceScaleFactor: 2, mobile: true, screenOrientation: size[0] > size[1] ? { type: 'landscapePrimary', angle: 90 } : { type: 'portraitPrimary', angle: 0 } });
    await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  } else await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 850, deviceScaleFactor: 1, mobile: false });
  const stepIs = (n, ms = 8000) => waitFor(`${T}.tut.step === ${n}`, ms, `Proving step ${n}`);
  const fitters = `${G}.ents.filter(e => !e.dead && e.owner === 0 && e.t === 'f_fitter')`;
  const walkers = `${G}.ents.filter(e => !e.dead && e.owner === 0 && e.t === 'f_walker')`;
  try {
    await chrome.send('Page.navigate', { url: 'about:blank' });
    await sleep(300);
    if (start) await start();
    else {
      await open('#debug');
      await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
      await js('window.__rift.proving()');
    }
    await waitFor(`${T} && ${T}.view && ${U} && !document.getElementById('tutPanel').hidden`, 15000, 'the Proving and its panel');
    if (await js(`${U}.shell.id`) !== 2) throw new Error('the battle shell is not Chapter 2\'s');
    await waitFor(`/The Proving/.test(document.getElementById('tutPanel').textContent)`, 3000, 'step 0 reads The Proving');
    await shot(`proving-0-${touchUI ? 'touch' : 'mouse'}`);
    if (touchUI) await tapEl('#tutContinue'); else await click('#tutContinue');
    await stepIs(1);
    // 1: select a Fitter (a tap or a click on it)
    const p = await js(`(() => { const ui = ${U}, e = ${fitters}[0]; ui.centerOn(e.x, e.y); return ui.toScreen(e.x, e.y); })()`);
    await sleep(200);
    if (touchUI) await tap(p[0], p[1]);
    else { await mouse('mousePressed', p[0], p[1]); await mouse('mouseReleased', p[0], p[1]); }
    await stepIs(2);
    // 2: Brace: Q, or the card's Brace button on touch; the panel's highlight is the Q button
    await waitFor(`[...document.querySelectorAll('#card .cmd')].some(b => (b.querySelector('kbd') || {}).textContent === 'Q')`, 3000, 'the Brace button');
    if (touchUI) {
      await waitFor(`document.getElementById('tutControl').textContent === 'Tap Brace'`, 3000, 'the collapsed line reads Tap Brace');
      await tapEl('#card .cmd[data-i="5"]');
    } else await key('q');
    await stepIs(3);
    await waitFor(`${U}.mode && ${U}.mode.k === 'cast' && ${U}.mode.ab === 'brace'`, 2000, 'Brace armed');
    await waitFor(`${G}.ents.some(e => !e.dead && e.owner === 1 && e.t === 't_spitter' && e.id >= 0)`, 3000, 'the Spitter wave');
    // 3: aim at the Walkers: a click; on touch, a tap places the ring and a tap inside casts
    const w = await js(`(() => { const ui = ${U}, ws = ${walkers}; const x = ws.reduce((s, e) => s + e.x, 0) / ws.length, y = ws.reduce((s, e) => s + e.y, 0) / ws.length; ui.centerOn(x, y); return ui.toScreen(x, y); })()`);
    await sleep(250);
    if (touchUI) {
      await waitFor(`document.getElementById('tutControl').textContent === 'Tap the Walkers'`, 3000, 'the collapsed line reads Tap the Walkers');
      await tap(w[0], w[1]);
      await waitFor(`${U}.mode && ${U}.mode.pt`, 2000, 'the ring placed');
      await waitFor(`document.getElementById('tutControl').textContent === 'Tap inside the ring'`, 3000, 'the collapsed line reads Tap inside the ring');
      await shot('proving-3-touch-ring');
      await tap(w[0] + 4, w[1] - 3);
    } else {
      await mouse('mouseMoved', w[0], w[1]);
      await sleep(150);
      await shot('proving-3-mouse-aim');
      await mouse('mousePressed', w[0], w[1]);
      await mouse('mouseReleased', w[0], w[1]);
    }
    await waitFor(`!${U}.mode`, 2000, 'the cast ends the mode');
    await stepIs(4, 20000);
    if (!(await js(`${G}.ents.some(e => !e.dead && e.owner === 0 && e.braceUntil > ${G}.tick)`))) throw new Error('nobody braced');
    await shot(`proving-4-${touchUI ? 'touch' : 'mouse'}`);
    // Skip the Proving: the debrief path ends at home
    if (touchUI) await tapEl('#tutChev');
    await click('#tutSkipAll');
    await click('#tutYes');
    if (end === 'home') await waitFor('!document.getElementById("home").hidden', 8000, 'home after skipping');
    else await end();
  } finally {
    if (touchUI) await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await chrome.send('Emulation.clearDeviceMetricsOverride');
  }
}
await step('Chapter 2 Proving by keyboard and mouse (CHAPTER2.md C3, #debug hook): Continue, a click selects a Fitter, Q arms Brace, the Spitter wave, a click braces the Walkers, Skip', () => provingRun(false));
await step('touch: Chapter 2 Proving on a phone (CHAPTER2.md C3): Continue, a tap on a Fitter, Brace on the card, a tap places the ring and a tap inside casts, the collapsed lines (phone landscape)', () => provingRun(true));

// ---------------------------------------------------------------- Chapter 2's client (CHAPTER2.md C4, behind the release switch)
const vis = (id) => `(document.getElementById('${id}') && !document.getElementById('${id}').hidden)`;
const SM = 'window.__riftStarmap';
async function phone360(touchUI = true) {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 740, deviceScaleFactor: 2, mobile: true, screenOrientation: { type: 'portraitPrimary', angle: 0 } });
  if (touchUI) await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
}
async function phoneDone() {
  await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await chrome.send('Emulation.clearDeviceMetricsOverride');
}
/** The wheel on screen: every system centre inside the canvas and 44 px from the next, every label inside it. */
async function wheelFits(what) {
  const r = await js(`(() => { const m = ${SM}, c = m.el.canvas.getBoundingClientRect(), L = m.L; const ids = Object.keys(L.pos); let min = 1e9;
    for (const a of ids) for (const b of ids) if (a < b) min = Math.min(min, Math.hypot(L.pos[a][0] - L.pos[b][0], L.pos[a][1] - L.pos[b][1]));
    const out = ids.filter((id) => { const l = L.labels[id]; return l.x < 0 || l.y < 0 || l.x + l.w > c.width || l.y + l.h > c.height; });
    return { min, out, w: c.width, vw: innerWidth }; })()`);
  if (r.min < 44) throw new Error(`${what}: two systems ${r.min.toFixed(1)} px apart`);
  if (r.out.length) throw new Error(`${what}: labels outside the wheel: ${r.out}`);
  if (r.w > r.vw) throw new Error(`${what}: the wheel is wider than the screen`);
}

await step('chapter select (CHAPTER2.md 3.1, C8 release): with no debug switch at all the Chapter 2 card is open and loads its chunk only when pressed; Chapter 1\'s menu is still one tap away', async () => {
  await reopen('#debug');
  await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
  await js('localStorage.removeItem("rift.campaign2.v1"); localStorage.removeItem("rift.campaign2.battle.v1")');
  // a plain page load, as every player gets it: no #debug, no #debug&ch2
  await reopen('');
  await waitFor('!document.getElementById("home").hidden', 10000, 'home page');
  if (await js('!!window.__rift || !!window.__riftStarmap')) throw new Error('debug hooks without #debug');
  await click('#btnCampaign');
  await waitFor(vis('campaign'), 3000, 'the Campaign screen');
  if (!(await js(`!document.getElementById('chap2').classList.contains('soon') && !/Coming soon/.test(document.getElementById('chap2').textContent) && document.getElementById('chap2').getAttribute('aria-disabled') !== 'true'`))) throw new Error('Chapter 2 still says Coming soon');
  if (!(await js(vis('cmpNew')))) throw new Error('Chapter 1\'s New campaign is not on the Campaign screen');
  if (await js(`!!document.getElementById('c2menu') || performance.getEntriesByType('resource').some(e => /campaign2-/.test(e.name))`)) throw new Error('the Chapter 2 chunk loaded before the card was pressed');
  await click('#chap2');
  await waitFor(vis('c2menu'), 8000, 'the Chapter 2 menu (its chunk loaded)');
  if (!(await js(`performance.getEntriesByType('resource').some(e => /campaign2-/.test(e.name))`))) throw new Error('the Chapter 2 menu opened without its lazy chunk');
  await click('#c2mBack');
  await waitFor(vis('campaign'), 3000, 'back on the Campaign screen');
});

/** C8 (CHAPTER2.md 11.6, decision 11): Chapter 2 played by touch from the home screen with no debug switch for the
 *  chapter (plain #debug only lets the step read the state): the card, a fresh start with the recap and the picker, the
 *  Proving skipped by touch, the wheel and a card, a battle launched and played a few seconds, Withdraw back to the
 *  wheel, and Continue after a reload resumes the same turn. With legacy, a Chapter 1 record instead: the one-page recap
 *  and Continue the story. */
async function chapter2TouchRun(w, h, name, { legacy = false } = {}) {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true, screenOrientation: w > h ? { type: 'landscapePrimary', angle: 90 } : { type: 'portraitPrimary', angle: 0 } });
  await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const C2 = 'window.__riftCampaign2';
  const toWheel = async (what) => {
    for (let i = 0; i < 16 && !(await js(`${vis('starmap2')} && !!${SM} && !!${SM}.L`)); i++) {
      if (await js(vis('debrief'))) await tapEl('#dbfContinue');
      else if (await js(vis('c2card'))) { if (await js(`!document.getElementById('c2cNext').hidden`)) await tapEl('#c2cNext'); else await tapEl('#c2cChoices button:not([disabled])'); }
      await sleep(400);
    }
    await waitFor(`${vis('starmap2')} && ${SM} && ${SM}.L`, 10000, what);
  };
  try {
    await reopen('#debug');
    await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
    const c1 = { ending: 'closing', stance: 'pact', chime: false, relay: 'shut', wren: 'saved', favour: 1, reserves: 1, tech: { w: 0, a: 0 }, medal: 'gold', level: 'standard', seed: 7, source: 'played' };
    await js(`(() => { localStorage.removeItem("rift.campaign2.v1"); localStorage.removeItem("rift.campaign2.battle.v1");
      const p = JSON.parse(localStorage.getItem("rift.profile.v1") || "{}"); p.legacy = p.legacy || {};
      ${legacy ? `p.legacy.c1 = ${JSON.stringify(c1)};` : 'delete p.legacy.c1;'} localStorage.setItem("rift.profile.v1", JSON.stringify(p)); })()`);
    await reopen('#debug');
    await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
    await tapEl('#btnCampaign');
    await waitFor(vis('campaign'), 3000, 'the Campaign screen');
    await tapEl('#chap2');
    await waitFor(vis('c2menu'), 8000, 'the Chapter 2 menu');
    // a hidden element takes no room (C8 completeness: the drill row's display:flex showed an empty box)
    const ghost = await js(`[...document.querySelectorAll('#c2menu [hidden]')].filter((e) => e.getBoundingClientRect().height > 0).map((e) => e.id || e.className).join(', ')`);
    if (ghost) throw new Error(`hidden yet drawn on the Chapter 2 menu: ${ghost}`);
    await shot(`c2rel-${name}-menu`);
    await tapEl('#c2mNew');
    await waitFor(vis('c2recap'), 3000, 'the recap');
    if (legacy) {
      // the one-page record recap: its lines, Continue the story and "Start from a different history"
      if (!(await js(`document.querySelectorAll('#c2rBody .c2recap-lines li').length >= 3 && ${vis('c2rOther')}`))) throw new Error('no record recap');
      await shot(`c2rel-${name}-legacy`);
      await tapEl('#c2rGo');
    } else {
      for (let i = 0; i < 3; i++) { await waitFor(vis('c2recap'), 3000, 'the recap'); await tapEl('#c2rGo'); }
      await waitFor(`document.querySelector('[data-canon="watch"]')`, 3000, 'the canon picker');
      await shot(`c2rel-${name}-picker`);
      await tapEl('[data-canon="watch"]');
    }
    await waitFor(`document.querySelector('[data-level="standard"]')`, 3000, 'the level picker');
    await tapEl('[data-level="standard"]');
    await waitFor(vis('c2card'), 3000, 'the opening card');
    const src = await js(`${C2}.state.legacy.source + ':' + ${C2}.state.legacy.ending`);
    if (src !== (legacy ? 'played:closing' : 'chosen:watch')) throw new Error(`the chapter started from ${src}`);
    await tapEl('#c2cNext');
    // the Proving: its panel, then Skip by touch (the panel's chevron opens it on a phone)
    await waitFor(`window.__rift.S.tut && ${U} && !document.getElementById('tutPanel').hidden`, 15000, 'the Proving');
    if (await js(`(() => { const b = document.getElementById('tutSkipAll'); return !b || b.hidden || !b.getBoundingClientRect().width; })()`)) await tapEl('#tutChev');
    await tapEl('#tutSkipAll');
    await tapEl('#tutYes');
    await toWheel('the wheel after the Proving');
    await waitFor(`!document.querySelector('#starmap2 .sm-report').hidden`, 3000, 'the first report');
    await wheelFits(`${name} turn 1`);
    await shot(`c2rel-${name}-wheel`);
    await tapEl('#starmap2 .sm-report .sm-orders');
    await sleep(350);
    // a card: a tap on a system with marks, then Brief, Begin
    const sys = await js(`Object.keys(${SM}.v.cards)[0]`);
    if (!sys) throw new Error('no system with marks on turn 1');
    const p = await js(`${SM}.positions()[${JSON.stringify(sys)}]`);
    await tap(p[0], p[1]);
    await waitFor(`document.querySelector('#starmap2 .sm-card .sm-commit')`, 3000, 'the target card');
    await sleep(350);
    await wheelTargets(`${name} card`);
    await shot(`c2rel-${name}-card`);
    await tapEl('#starmap2 .sm-commit');
    if (await js(`!!document.querySelector('#starmap2 .sm-confirm')`)) await tapEl('#starmap2 .sm-confirm .primary');
    await waitFor(vis('briefing'), 5000, 'the briefing');
    await tapEl('#brfBegin');
    await waitFor(`${U} && window.__rift.S.cmpBattle && ${U}.shell.id === 2 && window.__rift.S.session.game.tick > 0`, 15000, 'the Chapter 2 battle');
    // a few seconds of play: a tap selects the main building, and the battle runs
    const t0 = await js('window.__rift.S.session.game.tick');
    const hp = await js(`(() => { const ui = ${U}, e = ${hubJS}; ui.centerOn(e.x, e.y); return ui.toScreen(e.x, e.y); })()`);
    await sleep(200);
    await tap(hp[0], hp[1]);
    await waitFor(`${U}.sel.length === 1`, 3000, 'a tap selects the main building');
    await sleep(3000);
    if ((await js('window.__rift.S.session.game.tick')) < t0 + 40) throw new Error('the battle did not run');
    await shot(`c2rel-${name}-battle`);
    // C8 review: Save and exit, a reload, then Continue on the Campaign screen resumes the battle paused
    await tapEl('#menuBtn');
    await waitFor(`${vis('menu')} && /Save and exit/.test(document.getElementById('menuQuit').textContent)`, 3000, 'the pause menu with Save and exit');
    await tapEl('#menuQuit');
    await waitFor(vis('campaign'), 5000, 'the Campaign screen after Save and exit');
    await reopen('#debug');
    await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page after the reload');
    await tapEl('#btnCampaign');
    await waitFor(`${vis('campaign')} && /Chapter 2/.test(document.getElementById('cmpContinue').textContent)`, 3000, 'Continue names Chapter 2 mid-battle');
    await tapEl('#cmpContinue');
    await waitFor(`window.__rift.S.ui && window.__rift.S.cmpBattle && window.__rift.S.ui.shell.id === 2 && window.__rift.S.session.paused && ${vis('resumeBar')}`, 15000, 'the battle resumed paused after the reload');
    if ((await js('window.__rift.S.session.game.tick')) < t0 + 40) throw new Error('the resumed battle lost its progress');
    // back to the wheel: Withdraw from the pause menu, the debrief, the cards
    await tapEl('#menuBtn');
    await waitFor(vis('menu'), 3000, 'the pause menu');
    await tapEl('#menuSurrender');
    await toWheel('the wheel after the battle');
    const turn = await js(`${C2}.state.turn`);
    // a reload: the home screen's Campaign, then Continue, resumes the same turn on the wheel
    await reopen('#debug');
    await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page after the reload');
    await tapEl('#btnCampaign');
    await waitFor(`${vis('campaign')} && /Chapter 2/.test(document.getElementById('cmpContinue').textContent)`, 3000, 'Continue names Chapter 2');
    await tapEl('#cmpContinue');
    await waitFor(`${vis('starmap2')} && ${SM} && ${SM}.L && ${SM}.state.turn === ${turn}`, 10000, `turn ${turn} on the wheel after the reload`);
    await wheelFits(`${name} after the reload`);
  } finally {
    await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await chrome.send('Emulation.clearDeviceMetricsOverride');
  }
}
await step('touch: Chapter 2 released, from the home screen card on a phone held upright (C8, 390x844): a fresh start with the recap and the picker, the Proving skipped, the wheel, a card, a battle played a few seconds, Save and exit and Continue after a reload resumes it, Withdraw back to the wheel, Continue after a reload', () => chapter2TouchRun(390, 844, 'phoneP'));
await step('touch: Chapter 2 released on a phone held sideways (C8, 844x390): the same steps', () => chapter2TouchRun(844, 390, 'phoneL'));
await step('touch: Chapter 2 released on an iPad held upright (C8, 1024x1366): the same steps', () => chapter2TouchRun(1024, 1366, 'padP'));
await step('touch: Chapter 2 released on an iPad from a Chapter 1 record (C8, 1366x1024): the one-page recap, Continue the story, then the same steps', () => chapter2TouchRun(1366, 1024, 'padL-legacy', { legacy: true }));

await step('touch: Chapter 2 on a phone 360 px (CHAPTER2.md 11.5, #debug&ch2): chapter select, the recap and the canon picker, the Proving cast by touch, the first report on the wheel; on a later turn the Workshop sheet and Patience\'s toggle; labels and tap targets inside 360 px', async () => {
  await provingRun(true, {
    size: [360, 740],
    start: async () => {
      await reopen('#debug&ch2');
      await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
      // a player without a Chapter 1 record (an earlier step may have finished Chapter 1: that player gets the one-page
      // record recap instead of the three panels and the picker)
      await js(`(() => { localStorage.removeItem("rift.campaign2.v1"); localStorage.removeItem("rift.campaign2.battle.v1");
        const p = JSON.parse(localStorage.getItem("rift.profile.v1") || "{}"); if (p.legacy) delete p.legacy.c1;
        localStorage.setItem("rift.profile.v1", JSON.stringify(p)); })()`);
      await reopen('#debug&ch2');
      await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
      await tapEl('#btnCampaign');
      await waitFor(vis('campaign'), 3000, 'the Campaign screen');
      await tapEl('#chap2');
      await waitFor(vis('c2menu'), 8000, 'the Chapter 2 menu (its chunk loaded)');
      await shot('c2-menu-360');
      await tapEl('#c2mNew');
      for (let i = 0; i < 3; i++) { await waitFor(vis('c2recap'), 3000, 'the recap'); await tapEl('#c2rGo'); }
      await waitFor(`document.querySelector('[data-canon="watch"]')`, 3000, 'the canon picker');
      if (!(await js(`/Suggested/.test(document.querySelector('[data-canon="watch"]').textContent) && document.querySelectorAll('.c2pick small').length === 3`))) throw new Error('the picker lacks its Suggested badge or consequence lines');
      await shot('c2-picker-360');
      await tapEl('[data-canon="watch"]');
      await tapEl('[data-level="standard"]');
      await waitFor(vis('c2card'), 3000, 'the opening card');
      await tapEl('#c2cNext');
    },
    end: async () => {
      await waitFor(vis('c2card'), 8000, 'the Proving\'s beat card');
      await tapEl('#c2cNext');
      await waitFor(`${vis('starmap2')} && ${SM} && ${SM}.L`, 8000, 'the wheel');
      await waitFor(`!document.querySelector('#starmap2 .sm-report').hidden`, 3000, 'the first report');
      await wheelFits('turn 1');
      await shot('c2-map-t1-360');
    },
  });
  await phone360();
  try {
    await js('window.__rift.chapter2Fixture(8)');
    await waitFor(`${SM} && ${SM}.state && ${SM}.state.turn === 8`, 5000, 'the turn 8 fixture');
    await wheelFits('turn 8');
    // a header chip's note wraps over the map with the chip's name, and a tap closes it (C4 review)
    await tapEl('#starmap2 .sm2-chip.k-favour');
    await waitFor(`!document.querySelector('#starmap2 .sm2-note').hidden && /Favour 2/.test(document.querySelector('#starmap2 .sm2-note').textContent) && /keep it\./.test(document.querySelector('#starmap2 .sm2-note').textContent)`, 3000, 'the Favour note');
    if ((await rectOf('#starmap2 .sm2-note'))[2] > 360) throw new Error('the chip note is wider than the phone');
    await shot('c2-chipnote-360');
    await tapEl('#starmap2 .sm2-note');
    await waitFor(`document.querySelector('#starmap2 .sm2-note').hidden`, 2000, 'the note closed');
    // a tap on Patience's token opens the Landing's card, which names her hull (C4 review)
    const tk = await js(`(() => { const m = ${SM}, r = m.el.canvas.getBoundingClientRect(), b = m.tokenHits[0]; return [r.left + b.x + b.w / 2, r.top + b.y + b.h / 2]; })()`);
    await tap(tk[0], tk[1]);
    await waitFor(`${SM}.sheet && ${SM}.sheet.id === 'landing' && /Patience is moored here: hull 75 %/.test(document.querySelector('#starmap2 .sm-card').textContent)`, 3000, 'the Landing card with Patience');
    await sleep(300);
    await tapEl('#starmap2 .sm-x');
    await sleep(350); // the sheet slides away (it covers the footer until then)
    // Orders, then the Workshop: a tap opens an item, Buy asks once more with the effect, Confirm buys
    await tapEl('#starmap2 .sm2-ordersBtn');
    await waitFor(`document.querySelector('#starmap2 .sm-card.open .sm2-orow[data-act="workshop"]')`, 3000, 'the Orders sheet');
    await sleep(300); // the sheet slides up
    await tapEl('#starmap2 .sm-card [data-act="workshop"]');
    await waitFor(`/Cores 2 · one purchase this turn/.test(document.querySelector('#starmap2 .sm-card').textContent)`, 3000, 'the Workshop sheet');
    await tapEl('#starmap2 .sm2-wrow[data-id="jackrigs"]');
    await waitFor(`document.querySelector('#starmap2 .sm2-buy')`, 3000, 'the Buy button');
    await tapEl('#starmap2 .sm2-buy');
    await waitFor(`/2 arrive pre-placed/.test(document.querySelector('#starmap2 .sm-confirm').textContent)`, 3000, 'the confirm line');
    await shot('c2-workshop-360');
    await tapEl('#starmap2 .sm-confirm [data-act="yes"]');
    await waitFor(`window.__riftCampaign2.state.workshop.done.includes('jackrigs')`, 3000, 'Jackrigs bought');
    // a battle's card with Patience's toggle: a tap turns her on (her hull and risk on the row)
    const sys = await js(`Object.keys(${SM}.v.cards).find(id => ${SM}.cardOf({ op: ${SM}.v.cards[id].m.op, sys: id }).rows.some(r => r.k === 'patience' && !r.blocked))`);
    if (!sys) throw new Error('no battle with Patience\'s toggle open');
    const p = await js(`${SM}.positions()[${JSON.stringify(sys)}]`);
    await tap(p[0], p[1]);
    await waitFor(`document.querySelector('#starmap2 [data-act="tog"][data-k="patience"]')`, 3000, 'Patience\'s toggle');
    await sleep(300);
    if (!(await js(`/Hull 75 %/.test(document.querySelector('#starmap2 [data-k="patience"]').textContent)`))) throw new Error('no hull on Patience\'s row');
    const r = await rectOf('#starmap2 [data-k="patience"]');
    if (r[3] < 44) throw new Error(`Patience's toggle is ${r[3]} px tall`);
    await tapEl('#starmap2 [data-act="tog"][data-k="patience"]');
    await waitFor(`${SM}.op && ${SM}.op.patience === true && document.querySelector('#starmap2 [data-k="patience"]').classList.contains('on')`, 3000, 'Patience on');
    await shot('c2-patience-360');
  } finally { await phoneDone(); }
});

await step('touch: Chapter 2 battle Save and exit, then Continue resumes it paused (phone 360, #debug&ch2); a forced win shows the debrief and the next report', async () => {
  await phone360();
  try {
    await js('window.__rift.chapter2Fixture(8)');
    await waitFor(`${SM} && ${SM}.state && ${SM}.state.turn === 8 && ${vis('starmap2')}`, 5000, 'the turn 8 fixture');
    const sys = await js(`Object.keys(${SM}.v.cards)[0]`);
    const p = await js(`${SM}.positions()[${JSON.stringify(sys)}]`);
    await tap(p[0], p[1]);
    await tapEl('#starmap2 .sm-commit');
    if (await js(`!!document.querySelector('#starmap2 .sm-confirm')`)) await tapEl('#starmap2 .sm-confirm .primary');
    await waitFor(vis('briefing'), 5000, 'the briefing');
    if (!(await js(`/Act II · Turn 8/.test(document.getElementById('brfKicker').textContent)`))) throw new Error('the kicker');
    await tapEl('#brfBegin');
    await waitFor(`window.__rift.S.ui && window.__rift.S.cmpBattle && window.__rift.S.ui.shell.id === 2`, 10000, 'the Chapter 2 battle');
    await sleep(1500);
    await js('window.__rift.S.ui.opts.onMenu()');
    await waitFor(`!document.getElementById('menu').hidden`, 3000, 'the pause menu');
    if (!(await js(`/Save and exit/.test(document.getElementById('menuQuit').textContent) && /Withdraw/.test(document.getElementById('menuSurrender').textContent)`))) throw new Error('the pause menu is not the campaign\'s');
    await tapEl('#menuQuit');
    await waitFor(vis('campaign'), 5000, 'back on the Campaign screen');
    if (!(await js(`localStorage.getItem('rift.campaign2.battle.v1') && !localStorage.getItem('rift.campaign.battle.v1')`))) throw new Error('the battle went to the wrong key');
    if (!(await js(`/Chapter 2/.test(document.getElementById('cmpContinue').textContent)`))) throw new Error('Continue does not name Chapter 2');
    await tapEl('#cmpContinue');
    await waitFor(`window.__rift.S.ui && window.__rift.S.session.paused && ${vis('resumeBar')}`, 15000, 'resumed paused');
    await js('window.__riftCampaign2.winBattle()');
    await waitFor(vis('debrief'), 5000, 'the debrief');
    await shot('c2-debrief-360');
    for (let i = 0; i < 12 && !(await js(vis('starmap2'))); i++) {
      if (await js(vis('debrief'))) await tapEl('#dbfContinue');
      else if (await js(vis('c2card'))) { if (await js(`!document.getElementById('c2cNext').hidden`)) await tapEl('#c2cNext'); else await tapEl('#c2cChoices button:not([disabled])'); }
      await sleep(300);
    }
    await waitFor(`${vis('starmap2')} && ${SM}.state.turn === 9`, 15000, 'turn 9 on the wheel');
  } finally { await phoneDone(); }
});

await step('touch: Chapter 2 Hearing with a disabled-reason line (phone 360, #debug&ch2): Swear and Plead greyed with "You hold a Compact", Refuse says what it costs', async () => {
  await phone360();
  try {
    await js('window.__riftCampaign2.hearingFixture()');
    await waitFor(`${vis('c2card')} && /The Hearing/.test(document.getElementById('c2cTitle').textContent)`, 5000, 'the Hearing card');
    const r = await js(`(() => { const b = (id) => document.querySelector('#c2cChoices [data-choice="' + id + '"]');
      return { swear: b('swear').disabled, why: (b('swear').querySelector('.why') || {}).textContent || '', refuse: b('refuse').disabled, cost: (b('refuse').querySelector('.cost') || {}).textContent || '', h: b('refuse').getBoundingClientRect().height }; })()`);
    if (!r.swear || !/Compact/.test(r.why)) throw new Error(`Swear: ${JSON.stringify(r)}`);
    if (r.refuse || !/proof/.test(r.cost)) throw new Error(`Refuse: ${JSON.stringify(r)}`);
    if (r.h < 44) throw new Error('Refuse is smaller than 44 px');
    await shot('c2-hearing-360');
    await tapEl('#c2cChoices [data-choice="refuse"]');
    await waitFor(`window.__riftCampaign2.state.board === 'mutiny'`, 3000, 'Mutiny');
  } finally { await phoneDone(); }
});
/** Every visible control of the wheel's screen is at least 44 px tall (TOUCH.md), inside the screen and clear of the
 *  others (the sheet's contents scroll inside the sheet). */
async function wheelTargets(what, minH = 44) {
  const r = await js(`(() => { const root = document.getElementById('starmap2'); const out = []; const rs = [];
    for (const b of root.querySelectorAll('button')) { const q0 = b.getBoundingClientRect(); if (!q0.width || !q0.height || b.closest('[hidden]')) continue;
      if (root.querySelector('.sm-narrow') && b.closest('.sm-card:not(.open)')) continue; // a phone's closed sheet waits off screen
      if (q0.height < ${minH} - 0.5 && !b.classList.contains('sm-x')) out.push((b.className || b.tagName) + ' h' + Math.round(q0.height));
      // a control in the sheet's scrolling body counts only where the body shows it
      let q = { left: q0.left, right: q0.right, top: q0.top, bottom: q0.bottom };
      const sheet = b.closest('.sm-cbody'); if (sheet) { const s = sheet.getBoundingClientRect(); q.top = Math.max(q.top, s.top); q.bottom = Math.min(q.bottom, s.bottom); if (q.bottom - q.top < 1) continue; }
      if (q.left < -0.5 || q.top < -0.5 || q.right > innerWidth + 0.5 || q.bottom > innerHeight + 0.5) out.push((b.className || b.tagName) + ' outside');
      rs.push([b.className, q]); }
    for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) { const a = rs[i][1], b = rs[j][1];
      if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1 && !(a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom) && !(b.left >= a.left && b.right <= a.right && b.top >= a.top && b.bottom <= a.bottom)) out.push('overlap ' + rs[i][0] + ' / ' + rs[j][0]); }
    return out; })()`);
  if (r.length) throw new Error(`${what}: ${r.slice(0, 6).join('; ')}`);
}

await step('Chapter 2 wheel by keyboard and mouse at desktop size (#debug&ch2, C4 completeness): a click opens a card, arrow keys step, Enter briefs, Esc closes; the Endings sheet from the Draw chip; Stand by plays the enemy phase step by step, a click skips it', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 850, deviceScaleFactor: 1, mobile: false });
  try {
    await js('window.__rift.chapter2Fixture(8)');
    await waitFor(`${SM} && ${SM}.state && ${SM}.state.turn === 8 && ${vis('starmap2')} && ${SM}.L`, 8000, 'the turn 8 fixture');
    await wheelFits('desktop');
    await wheelTargets('desktop', 36); // mouse sizes on a desktop (TOUCH.md's 44 px is for touch)
    // a real mouse click on a battle's disc
    const sys = await js(`Object.keys(${SM}.v.cards)[0]`);
    const p = await js(`${SM}.positions()[${JSON.stringify(sys)}]`);
    await mouse('mousePressed', p[0], p[1]); await mouse('mouseReleased', p[0], p[1]);
    await waitFor(`${SM}.sel === ${JSON.stringify(sys)} && document.querySelector('#starmap2 .sm-card.open .sm-commit')`, 3000, 'the target card');
    // arrow keys step to a neighbour, and back
    await key('ArrowRight');
    await waitFor(`${SM}.sel && ${SM}.sel !== ${JSON.stringify(sys)}`, 2000, 'ArrowRight moves the selection');
    await key('Escape');
    await waitFor(`!${SM}.sheet && !${SM}.sel`, 2000, 'Esc closes the card');
    // Enter briefs the selected battle (focus on the wheel), the briefing's Back returns to the map
    await mouse('mousePressed', p[0], p[1]); await mouse('mouseReleased', p[0], p[1]);
    await waitFor(`${SM}.op && ${SM}.op.sys === ${JSON.stringify(sys)}`, 2000, 'selected again');
    await js(`${SM}.el.canvas.focus()`);
    await key('Enter');
    if (await js(`!!document.querySelector('#starmap2 .sm-confirm')`)) await click('#starmap2 .sm-confirm .primary');
    await waitFor(vis('briefing'), 5000, 'Enter briefs the battle');
    await click('#brfBack');
    await waitFor(`${vis('starmap2')} && window.__riftCampaign2.state.phase !== 'briefing'`, 5000, 'back on the wheel');
    // the Draw chip opens the Endings sheet
    await click('#starmap2 .sm2-chip.k-draw');
    await waitFor(`${SM}.sheet && ${SM}.sheet.k === 'endings' && /Deep Well/.test(document.querySelector('#starmap2 .sm-card').textContent)`, 3000, 'the Endings sheet');
    await key('Escape');
    // Stand by: the enemy phase plays as captions over a map that changes step by step; a click on the wheel skips it
    await click('#starmap2 .sm-standby');
    await waitFor(`document.querySelector('#starmap2 [data-act=standbyGo]')`, 3000, 'the Stand by sheet');
    await click('#starmap2 [data-act=standbyGo]');
    await waitFor(`${SM}.anim && !${SM}.el.caption.hidden && ${SM}.anim.disp`, 5000, 'the enemy phase captions');
    if (!(await js(`${SM}.anim.disp.state !== ${SM}.state || ${SM}.anim.steps.length === 1`))) throw new Error('the enemy phase map is not replayed step by step');
    await shot('c2-enemy-desktop');
    const c = await js(`(() => { const r = ${SM}.el.canvas.getBoundingClientRect(); return [r.left + 5, r.top + r.height - 5]; })()`);
    await mouse('mousePressed', c[0], c[1]); await mouse('mouseReleased', c[0], c[1]);
    await waitFor(`!${SM}.anim && ${SM}.el.caption.hidden && ${SM}.state.turn === 9`, 3000, 'a click skips to turn 9');
  } finally { await chrome.send('Emulation.clearDeviceMetricsOverride'); }
});

// C6: Strand's Detachment and the requests (CHAPTER2.md 5.8, 5.9), by touch at 360 px and by mouse at desktop size
const DET = (order, sys) => `#starmap2 [data-free='${JSON.stringify({ a: 'detach', order, sys })}']`;
const C2 = 'window.__riftCampaign2';
async function detachFixture() {
  await js(`window.__rift.chapter2Fixture('detach')`);
  await waitFor(`${SM} && ${SM}.state && ${SM}.state.turn === 9 && ${vis('starmap2')} && ${SM}.L && ${C2}.state.detachment.at === 'landing'`, 8000, 'the Detachment fixture');
  await sleep(300);
}
await step('touch: Strand\'s Detachment and a request on a phone 360 px (CHAPTER2.md 5.8, 5.9, C6, #debug&ch2): the Orders row says where it stands, its orders grouped with results printed, a tap marches it; the request card\'s Go to; Rest from a system\'s card answers Hale\'s quiet word', async () => {
  await phone360();
  try {
    await reopen('#debug&ch2');
    await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
    await detachFixture();
    if (await js(`!document.querySelector('#starmap2 .sm-report').hidden`)) { await tapEl('#starmap2 [data-act="closeReport"]'); await sleep(300); }
    await tapEl('#starmap2 .sm2-ordersBtn');
    await waitFor(`document.querySelector('#starmap2 .sm-card.open .sm2-orow[data-id="detach"]')`, 3000, 'the Orders sheet with the Detachment');
    await sleep(350);
    if (!(await js(`/At Deepbriar Landing\./.test(document.querySelector('#starmap2 .sm2-orow[data-id="detach"]').textContent)`))) throw new Error('the Detachment row does not say where it stands');
    // the request card: ask, deadline, reward, penalty and Go to
    if (!(await js(`(() => { const t = document.querySelector('#starmap2 .sm-card .sm2-req').textContent; return /a quiet word/.test(t) && /until turn 11/.test(t) && /Reward/.test(t) && /If ignored/.test(t); })()`))) throw new Error('the request card lacks its terms');
    await tapEl('#starmap2 .sm2-orow[data-id="detach"]');
    await waitFor(`document.querySelectorAll('#starmap2 .sm2-ig').length >= 2 && document.querySelector(${JSON.stringify(DET('move', 'gall'))})`, 3000, 'the Detachment\'s orders, grouped');
    await sleep(200);
    await wheelTargets('360 Detachment orders');
    if (!(await js(`/2 lanes/.test(document.querySelector(${JSON.stringify(DET('move', 'gall'))}).textContent)`))) throw new Error('the march does not say how far');
    // a Take of a Thornkin system prints its trust cost before it is pressed (C6 review)
    if (!(await js(`/Costs Burl's trust/.test(document.querySelector(${JSON.stringify(DET('take', 'quill'))}).textContent)`))) throw new Error('the Take does not print its trust cost');
    // a disabled order (a Hard or Desperate target, 5.8) says why
    if (!(await js(`[...document.querySelectorAll('#starmap2 .sm2-it[data-free*="detach"][disabled]')].every((b) => b.querySelector('small.why'))`))) throw new Error('a disabled Detachment order without its reason');
    await shot('c2-detach-orders-360');
    await tapEl(DET('move', 'gall'));
    await waitFor(`${C2}.state.detachment.at === 'gall' && /Ordered this turn/.test(document.querySelector('#starmap2 .sm2-orow[data-id="detach"]').textContent)`, 3000, 'it marched to Gall Barrow');
    if (await js(`!!document.querySelector('#starmap2 .sm2-it[data-free*="detach"]')`)) throw new Error('a second order is offered in the same turn');
    // the request's Go to opens Brine Ladder's card
    await tapEl('#starmap2 .sm-card .sm2-go');
    await waitFor(`${SM}.sheet && ${SM}.sheet.k === 'sys' && ${SM}.sheet.id === 'ladder'`, 3000, 'Go to opens Brine Ladder');
    await sleep(350);
    await tapEl('#starmap2 .sm-x');
    await sleep(350);
    // the token moved with it: Gall Barrow's card says so
    const g = await js(`${SM}.positions().gall`);
    await tap(g[0], g[1]);
    await waitFor(`${SM}.sheet && ${SM}.sheet.id === 'gall' && /Strand's Detachment is here/.test(document.querySelector('#starmap2 .sm-card').textContent)`, 3000, 'Gall Barrow\'s card with the Detachment');
    await sleep(350);
    await tapEl('#starmap2 .sm-x');
    await sleep(350);
    // a fresh turn: Rest from Gall Barrow's own card, next to Brine Ladder, answers the request
    await detachFixture();
    if (await js(`!document.querySelector('#starmap2 .sm-report').hidden`)) { await tapEl('#starmap2 [data-act="closeReport"]'); await sleep(300); }
    const g2 = await js(`${SM}.positions().gall`);
    await tap(g2[0], g2[1]);
    await waitFor(`document.querySelector(${JSON.stringify(DET('rest', 'gall'))})`, 3000, 'Rest on Gall Barrow\'s card');
    await sleep(350);
    if (!(await js(`/Hale's quiet word/.test(document.querySelector(${JSON.stringify(DET('rest', 'gall'))}).textContent)`))) throw new Error('the Rest button does not name the request');
    await wheelTargets('360 system card with Strand\'s orders');
    await shot('c2-detach-card-360');
    await tapEl(DET('rest', 'gall'));
    await waitFor(`${C2}.state.detachment.at === 'gall' && ${C2}.state.detachment.rest === 1 && !${C2}.state.requests.some((r) => r.id === 'quiet_word')`, 3000, 'resting at Gall Barrow, the quiet word answered');
    // C6 review: a Take prints its trust cost; Burl's Hungry Walk keeps Spindlewood out of Strand's hands (disabled, saying who asked)
    if (await js(`!!${SM}.sheet`)) { await tapEl('#starmap2 .sm-x'); await sleep(350); }
    await js(`window.__rift.chapter2Fixture('detach-walk')`);
    await waitFor(`${C2}.state.detachment.at === 'cullet' && ${C2}.state.requests.some((r) => r.id === 'hungry_walk') && ${SM}.L`, 8000, 'the Hungry Walk fixture');
    await sleep(300);
    if (await js(`!document.querySelector('#starmap2 .sm-report').hidden`)) { await tapEl('#starmap2 [data-act="closeReport"]'); await sleep(300); }
    await tapEl('#starmap2 .sm2-ordersBtn');
    await waitFor(`document.querySelector('#starmap2 .sm-card.open .sm2-orow[data-id="detach"]')`, 3000, 'the Orders sheet');
    await sleep(350);
    await tapEl('#starmap2 .sm2-orow[data-id="detach"]');
    await waitFor(`document.querySelector(${JSON.stringify(DET('take', 'spindle'))})`, 3000, 'Spindlewood under Take');
    await sleep(200);
    if (!(await js(`(() => { const b = document.querySelector(${JSON.stringify(DET('take', 'spindle'))}); return b.disabled && /Burl asked you to fight here yourself/.test(b.textContent); })()`))) throw new Error('Spindlewood\'s Take is not disabled with the request named');
    await wheelTargets('360 Detachment orders with a request');
    await shot('c2-detach-request-360');
  } finally { await phoneDone(); }
});

await step('Strand\'s Detachment by mouse at desktop size (C6, #debug&ch2): the Orders row, a click marches it; a battle card\'s Why? list opens and closes', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 850, deviceScaleFactor: 1, mobile: false });
  const mouseEl = async (sel) => { const r = await rectOf(sel); if (!r) throw new Error(`no visible ${sel}`); await mouse('mousePressed', r[0], r[1]); await mouse('mouseReleased', r[0], r[1]); };
  try {
    await detachFixture();
    if (await js(`!document.querySelector('#starmap2 .sm-report').hidden`)) { await mouseEl('#starmap2 [data-act="closeReport"]'); await sleep(200); }
    await mouseEl('#starmap2 .sm2-ordersBtn');
    await waitFor(`document.querySelector('#starmap2 .sm2-orow[data-id="detach"]')`, 3000, 'the Orders sheet');
    await mouseEl('#starmap2 .sm2-orow[data-id="detach"]');
    await waitFor(`document.querySelector(${JSON.stringify(DET('move', 'chalk'))})`, 3000, 'the Detachment\'s orders');
    await wheelTargets('desktop Detachment orders', 36);
    await mouseEl(DET('move', 'chalk'));
    await waitFor(`${C2}.state.detachment.at === 'chalk'`, 3000, 'it marched to Chalk Sound');
    await key('Escape');
    await waitFor(`!${SM}.sheet`, 2000, 'Esc closes the sheet');
    const sys = await js(`Object.keys(${SM}.v.cards)[0]`);
    const p = await js(`${SM}.positions()[${JSON.stringify(sys)}]`);
    await mouse('mousePressed', p[0], p[1]); await mouse('mouseReleased', p[0], p[1]);
    await waitFor(`document.querySelector('#starmap2 .sm-card.open [data-act="why"]')`, 3000, 'the target card\'s Why?');
    await mouseEl('#starmap2 [data-act="why"]');
    await waitFor(`document.querySelector('#starmap2 .sm-whybox') && /You bring/.test(document.querySelector('#starmap2 .sm-whybox').textContent) && /They have/.test(document.querySelector('#starmap2 .sm-whybox').textContent)`, 3000, 'the Why? list');
    await shot('c2-why-desktop');
    await mouseEl('#starmap2 [data-act="why"]');
    await waitFor(`!document.querySelector('#starmap2 .sm-whybox')`, 2000, 'Why? closes');
  } finally { await chrome.send('Emulation.clearDeviceMetricsOverride'); }
});

await step('touch: the Chapter 2 wheel and its sheets at phone landscape 844x390 and on an iPad (1180x820, 820x1180): every system 44 px apart, labels inside, every control 44 px tall, inside the screen and clear of the others (#debug&ch2)', async () => {
  for (const [w, h] of [[844, 390], [1180, 820], [820, 1180], [360, 740]]) {
    await chrome.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true, screenOrientation: w > h ? { type: 'landscapePrimary', angle: 90 } : { type: 'portraitPrimary', angle: 0 } });
    await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    try {
      await reopen('#debug&ch2');
      await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
      await js('window.__rift.chapter2Fixture(8)');
      await waitFor(`${SM} && ${SM}.state && ${SM}.state.turn === 8 && ${vis('starmap2')} && ${SM}.L`, 8000, 'the turn 8 fixture');
      await sleep(300);
      const what = `${w}x${h}`;
      await wheelFits(what);
      await wheelTargets(`${what} map`);
      const sys = await js(`Object.keys(${SM}.v.cards).find(id => ${SM}.cardOf({ op: ${SM}.v.cards[id].m.op, sys: id }).rows.some(r => r.k === 'patience'))`);
      const p = await js(`${SM}.positions()[${JSON.stringify(sys)}]`);
      await tap(p[0], p[1]);
      await waitFor(`document.querySelector('#starmap2 .sm-card.open .sm-commit')`, 3000, 'the target card');
      await sleep(350); // the sheet slides in
      await wheelTargets(`${what} target card`);
      await shot(`c2-card-${what}`);
      await tapEl('#starmap2 .sm-x');
      await sleep(350); // the sheet slides away (it covers the footer until then)
      await tapEl('#starmap2 .sm2-ordersBtn');
      await waitFor(`document.querySelector('#starmap2 .sm-card.open .sm2-orow')`, 3000, 'the Orders sheet');
      await sleep(350);
      await wheelTargets(`${what} Orders`);
      await tapEl('#starmap2 .sm-card [data-act="workshop"]');
      await waitFor(`document.querySelector('#starmap2 .sm2-wrow')`, 3000, 'the Workshop sheet');
      await sleep(350);
      await wheelTargets(`${what} Workshop`);
      await tapEl('#starmap2 .sm2-voice[data-who="brask"]');
      await waitFor(`${SM}.sheet && ${SM}.sheet.k === 'voice'`, 3000, 'Brask\'s sheet');
      await sleep(350);
      await wheelTargets(`${what} voice`);
    } finally { await phoneDone(); }
  }
});

await step('touch: the Proving saves in Chapter 2\'s own battle key and Continue resumes it paused (phone 360, #debug&ch2); Kettle Yard\'s key is never touched', async () => {
  await phone360();
  try {
    await reopen('#debug&ch2');
    await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
    await js(`(() => { for (const k of ['rift.campaign2.v1', 'rift.campaign2.battle.v1', 'rift.campaign.battle.v1']) localStorage.removeItem(k);
      localStorage.setItem('rift.campaign.battle.v1', JSON.stringify({ v: 1, kind: 'tutorial', marker: 'kettle' })); })()`);
    await tapEl('#btnCampaign');
    await tapEl('#chap2');
    await waitFor(vis('c2menu'), 8000, 'the Chapter 2 menu');
    await tapEl('#c2mNew');
    for (let i = 0; i < 6 && !(await js(`!!document.querySelector('#c2rBody [data-canon="watch"]') || !!document.querySelector('#c2rBody [data-level="standard"]')`)); i++) { await tapEl('#c2rGo'); await sleep(150); }
    if (await js(`!!document.querySelector('#c2rBody [data-canon="watch"]')`)) await tapEl('#c2rBody [data-canon="watch"]');
    await tapEl('#c2rBody [data-level="standard"]');
    await waitFor(vis('c2card'), 3000, 'the opening card');
    await tapEl('#c2cNext');
    await waitFor(`window.__rift.S.tut && window.__rift.S.tut.view && window.__rift.S.session && !document.getElementById('tutPanel').hidden`, 15000, 'the Proving and its panel');
    await sleep(800);
    await js('window.__rift.S.ui.opts.onMenu()');
    await waitFor(`!document.getElementById('menu').hidden && /Save and exit/.test(document.getElementById('menuQuit').textContent)`, 3000, 'the pause menu with Save and exit');
    await tapEl('#menuQuit');
    await waitFor(`!document.getElementById('home').hidden || ${vis('campaign')}`, 5000, 'left the Proving');
    const saved = await js(`(() => { const b = JSON.parse(localStorage.getItem('rift.campaign2.battle.v1') || 'null'); const k = JSON.parse(localStorage.getItem('rift.campaign.battle.v1') || 'null'); return { kind: b && b.kind, table: b && b.tutorial && b.tutorial.table, kettle: k && k.marker }; })()`);
    if (saved.kind !== 'proving') throw new Error(`the Proving's save: ${JSON.stringify(saved)}`);
    if (saved.kettle !== 'kettle') throw new Error('Kettle Yard\'s key was overwritten');
    await tapEl('#btnCampaign');
    if (!(await js(`/Chapter 2/.test(document.getElementById('cmpContinue').textContent)`))) throw new Error('Continue does not name Chapter 2');
    await tapEl('#cmpContinue');
    await waitFor(`window.__rift.S.tut && window.__rift.S.session && window.__rift.S.session.paused && ${vis('resumeBar')}`, 15000, 'the Proving resumed paused');
    if (await js(`window.__rift.S.tut.T.id`) !== 'proving') throw new Error('the resumed table is not the Proving');
    await js('window.__riftCampaign2.endProving("won")');
    await waitFor(vis('c2card'), 5000, 'the Proving\'s beat card');
    if (await js(`!!localStorage.getItem('rift.campaign2.battle.v1')`)) throw new Error('the Proving\'s save outlived its end');
    await js(`localStorage.removeItem('rift.campaign.battle.v1')`);
  } finally { await phoneDone(); }
});

await step('the Proving: leaving with Save and exit right after the Command Yard falls is not undone by the drill\'s restart (C4 review; phone landscape, #debug&ch2)', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
  await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  try {
    await reopen('#debug&ch2');
    await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
    await js(`localStorage.removeItem('rift.campaign2.v1'); localStorage.removeItem('rift.campaign2.battle.v1')`);
    await tapEl('#btnCampaign');
    await tapEl('#chap2');
    await waitFor(vis('c2menu'), 8000, 'the Chapter 2 menu');
    await tapEl('#c2mNew');
    for (let i = 0; i < 6 && !(await js(`!!document.querySelector('#c2rBody [data-canon="watch"]') || !!document.querySelector('#c2rBody [data-level="standard"]')`)); i++) { await tapEl('#c2rGo'); await sleep(150); }
    if (await js(`!!document.querySelector('#c2rBody [data-canon="watch"]')`)) await tapEl('#c2rBody [data-canon="watch"]');
    await tapEl('#c2rBody [data-level="standard"]');
    await waitFor(vis('c2card'), 3000, 'the opening card');
    await tapEl('#c2cNext');
    await waitFor(`window.__rift.S.tut && window.__rift.S.session && window.__rift.S.tut.view`, 15000, 'the Proving');
    await sleep(1000);
    // the Command Yard falls: the table schedules its drill restart (2.6 s); the player leaves at once
    await js(`(() => { const g = window.__rift.S.session.game; const y = g.ents.find(e => e.owner === 0 && e.t === 'f_hub' && !e.dead); window.__rift.simTest.kill(g, y); })()`);
    await waitFor('window.__rift.S.tut && window.__rift.S.tut.finished', 5000, 'the restart scheduled');
    await js('window.__rift.S.ui.opts.onMenu()');
    await sleep(150);
    await js(`document.getElementById('menuQuit').click()`);
    await waitFor(`!document.getElementById('home').hidden && !window.__rift.S.session`, 3000, 'home after Save and exit');
    await sleep(3500);
    const after = await js(`({ home: ${vis('home')}, session: !!window.__rift.S.session, tut: !!window.__rift.S.tut, hud: !document.getElementById('hud').hidden, save: !!localStorage.getItem('rift.campaign2.v1') })`);
    if (!after.home || after.session || after.tut || after.hud) throw new Error(`the drill restarted after the player left: ${JSON.stringify(after)}`);
    if (!after.save) throw new Error('the Chapter 2 campaign save was wiped');
  } finally { await phoneDone(); }
});

await step('a Chapter 2 save that Chapter 2 cannot read does not keep Continue (C4 review, #debug&ch2): Continue falls back to Chapter 1 and stays there', async () => {
  // a Chapter 1 campaign (made by the rules in Node, written as the store writes it), lastChapter 2, and a Chapter 2
  // entry the title screen's peek accepts but Chapter 2's own load rejects (an empty system map)
  const { createStore, memoryStorage, KEYS } = await import('../src/campaign/store.js');
  const { newCampaign, finishTutorial } = await import('../src/campaign/rules.js');
  const mem = memoryStorage();
  createStore(mem).save(finishTutorial(newCampaign(11)).state);
  const c1 = mem.get(KEYS.campaign);
  await reopen('#debug&ch2');
  await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
  const keep = await js(`localStorage.getItem('rift.campaign.v1')`);
  await js(`(() => { for (const k of ['rift.campaign2.v1', 'rift.campaign2.battle.v1', 'rift.campaign.battle.v1']) localStorage.removeItem(k);
    localStorage.setItem('rift.campaign.v1', ${JSON.stringify(c1)});
    const p = JSON.parse(localStorage.getItem('rift.profile.v1') || '{}'); p.lastChapter = 2; localStorage.setItem('rift.profile.v1', JSON.stringify(p));
    localStorage.setItem('rift.campaign2.v1', JSON.stringify({ v: 1, chapter: 2, turn: 5, seed: 3, phase: 'orders', flags: { act: 2 }, sys: {} })); })()`);
  await reopen('#debug&ch2');
  await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
  await click('#btnCampaign');
  await waitFor(vis('campaign'), 3000, 'the Campaign screen');
  if (!(await js(`/Chapter 2/.test(document.getElementById('cmpContinue').textContent)`))) throw new Error('Continue does not pick Chapter 2 (the case under test)');
  await click('#cmpContinue');
  await waitFor(`JSON.parse(localStorage.getItem('rift.profile.v1')).lastChapter === 1`, 8000, 'lastChapter back to 1');
  await waitFor(`!document.getElementById('toast').hidden && /could not be read/.test(document.getElementById('toast').textContent)`, 3000, 'the toast');
  await reopen('#debug&ch2');
  await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
  await click('#btnCampaign');
  await waitFor(vis('campaign'), 3000, 'the Campaign screen');
  if (await js(`/Chapter 2/.test(document.getElementById('cmpContinue').textContent)`)) throw new Error('Continue still picks the unreadable Chapter 2 save');
  await js(`(() => { localStorage.removeItem('rift.campaign2.v1'); const k = ${JSON.stringify(keep)}; if (k) localStorage.setItem('rift.campaign.v1', k); else localStorage.removeItem('rift.campaign.v1'); })()`);
  await reopen('#debug');
  await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
});

await step('Chapter 2 goal marks on the battlefield (C4 review): the guard and the target each get a mark over them (gallery scene "governor")', async () => {
  await js(`window.__rift.gallery('governor')`);
  await waitFor(`window.__rift.S.ui && window.__rift.S.ui.renderer && window.__rift.S.ui.renderer.goalStat >= 2`, 5000, 'two goal marks drawn');
  await shot('c2-goal-marks');
  await js('window.__rift.S.ui.opts.onMenu && window.__rift.S.ui.opts.onMenu()');
  await sleep(100);
  await js(`document.getElementById('menuQuit').click()`);
  await waitFor(`!document.getElementById('home').hidden`, 3000, 'home');
});

// ---------------------------------------------------------------- deploy and pack (Deep Tier M5, docs/ADVANCED.md 3.10, 4.4)
/** two Jackrigs of the local seat in front of its hub (the sim's test hooks), selected */
const deploySetup = () => js(`(() => { const S = window.__rift.S, g = S.session.game, seat = S.session.seat, h = ${hubJS}, T = window.__rift.simTest;
  const at = (dx, dy) => [h.x + dx * 256, h.y + dy * 256];
  const os = [0, 1].map((k) => T.spawnUnit(g, 'f_outrig', seat, ...at(4 + 1.5 * k, 4)));
  T.recount(g);
  S.ui.setSelection(os.map((e) => e.id));
  S.ui.centerOn(h.x + 5 * 256, h.y + 4 * 256);
  return { os: os.map((e) => e.id), far: at(10, 6) }; })()`);
const modeSent = (pred = 'true') => `window.__sent.some(c => c.t === 'cast' && c.ab === 'mode' && ${pred})`;
const formsJS = (ids) => `${JSON.stringify(ids)}.map(id => window.__rift.S.session.game.byId.get(id).t)`;
await step('deploy by keyboard and mouse (ADVANCED.md 4.4): slot 4 Anchor with D, hovering it shows the anchored reach, D anchors both Jackrigs (held, its key repeats switch nothing more), the trait line, Pack, Shift+D queues, a right-click move on an anchored unit packs it first, a right click on a flyer out of reach walks them in and anchors', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 850, deviceScaleFactor: 1, mobile: false });
  const S = 'window.__rift.S', G = `${S}.session.game`, UI = `${S}.ui`;
  try {
    await chrome.send('Page.navigate', { url: 'about:blank' });
    await sleep(300);
    await open('#debug');
    await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
    await js(`localStorage.setItem('rift.faction', 'forge'); localStorage.setItem('rift.map', 'duel')`);
    await js(`(() => { const R = window.__rift; R.SK.rows = null; R.SK.map = 'duel'; R.SK.tech = 'deep'; R.openSkirmish(); R.startSkirmish(); })()`);
    await waitFor(`${S}.session && ${G}.tick > 20 && !document.getElementById("hud").hidden`, 15000, 'Deep Tier skirmish');
    await js(`(() => { const g = ${G}; for (const p of g.players) if (p.seat !== ${S}.session.seat) p.ai = null;
      window.__sent = []; const s0 = ${S}.session.send.bind(${S}.session); ${S}.session.send = (c) => { window.__sent.push(c); s0(c); }; })()`);
    const set = await deploySetup();
    await sleep(400);
    const face = await js(`(() => { const s = ${UI}.hud.slots[4], b = document.querySelector('#card .cmd[data-i="4"]'); return s && b ? [s.name, b.querySelector('kbd').textContent, !!b.querySelector('img')] : null; })()`);
    if (!face || face[0] !== 'Anchor' || face[1] !== 'D' || !face[2]) throw new Error(`Anchor button ${JSON.stringify(face)}`);
    // hovering the button shows the anchored reach (deployPeek), as holding D does
    const r4 = await rectOf('#card .cmd[data-i="4"]');
    await mouse('mouseMoved', r4[0], r4[1]);
    await waitFor(`${UI}.deployPeek()`, 2000, 'the anchored reach shows on hover');
    await shot('deploy-mouse-peek');
    await mouse('mouseMoved', 700, 300);
    await sleep(150);
    // D anchors both; D held (key repeats past the 2 s anchoring) shows the reach and switches nothing more
    await chrome.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'd', text: 'd' });
    await waitFor(modeSent(`c.dir === 1 && c.ids.length === 2 && !c.q`), 2000, 'D sends the switch');
    await waitFor(`${formsJS(set.os)}.every(t => t === 'f_outrig_d')`, 12000, 'both anchored');
    for (let i = 0; i < 6; i++) { await chrome.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'd', text: 'd', autoRepeat: true }); await sleep(60); }
    const held = await js(`[window.__sent.filter(c => c.t === 'cast' && c.ab === 'mode').length, ${UI}.keys.has('D')]`);
    await chrome.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'd' });
    if (held[0] !== 1 || !held[1]) throw new Error(`a held D switched again or lost its peek ${JSON.stringify(held)}`);
    await waitFor(`${UI}.hud.slots[4] && ${UI}.hud.slots[4].name === 'Pack'`, 2000, 'the button reads Pack');
    await js(`${UI}.setSelection([${set.os[0]}])`);
    await waitFor(`/Self-anchoring:/.test(document.getElementById('panel').textContent) && /Jackrig \\(anchored\\)/.test(document.getElementById('panel').textContent)`, 3000, 'the anchored card and its trait line');
    await shot('deploy-mouse-anchored');
    await js(`${UI}.setSelection(${JSON.stringify(set.os)})`);
    await sleep(200);
    // Shift+D queues the pack
    await chrome.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'D', text: 'D', modifiers: 8 });
    await chrome.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'D', modifiers: 8 });
    await waitFor(modeSent(`c.dir === -1 && c.q === true`), 2000, 'Shift+D queues Pack');
    await waitFor(`${formsJS(set.os)}.every(t => t === 'f_outrig')`, 12000, 'both packed');
    // anchor again, then a right-click move: pack first, then the move
    const n0 = await js('window.__sent.length');
    await waitFor(`${UI}.hud.slots[4] && ${UI}.hud.slots[4].name === 'Anchor'`, 2000, 'the button reads Anchor again');
    await key('d');
    await waitFor(`window.__sent.slice(${n0}).some(c => c.t === 'cast' && c.ab === 'mode' && c.dir === 1)`, 2000, 'D sends the second anchor');
    await waitFor(`${formsJS(set.os)}.every(t => t === 'f_outrig_d')`, 12000, 'anchored again');
    const p = await js(`${UI}.toScreen(${set.far[0]}, ${set.far[1]})`);
    await mouse('mousePressed', p[0], p[1], 'right');
    await mouse('mouseReleased', p[0], p[1], 'right');
    await waitFor(`${JSON.stringify(set.os)}.every(id => { const e = ${G}.byId.get(id); return e.orders[0] && e.orders[0].k === 'mode' && e.orders[1]; })`, 2000, 'a pack in front of the move');
    await waitFor(`${formsJS(set.os)}.every(t => t === 'f_outrig')`, 8000, 'packed for the move');
    // a right click on an enemy flyer out of the anchored reach: they walk into reach, anchor and fire (M5 review)
    await waitFor(`${JSON.stringify(set.os)}.every(id => !${G}.byId.get(id).orders.length)`, 12000, 'the move done');
    const fly = await js(`(() => { const S = window.__rift.S, g = S.session.game, seat = S.session.seat, h = ${hubJS}, T = window.__rift.simTest;
      const foe = g.players.find(p => p.seat !== seat).seat;
      const w = T.spawnUnit(g, 't_wasp', foe, h.x + 1 * 256, h.y - 4 * 256); w.orders.push({ k: 'hold' }); w.hp = 100000; T.recount(g);
      return { id: w.id, hp: w.hp }; })()`);
    await sleep(300);
    const wp = await js(`(() => { const w = ${G}.byId.get(${fly.id}); ${UI}.centerOn(w.x + 4 * 256, w.y + 4 * 256); return ${UI}.toScreen(w.x, w.y - 128); })()`); // a flyer is drawn (and picked) half a tile up
    await mouse('mousePressed', wp[0], wp[1], 'right');
    await mouse('mouseReleased', wp[0], wp[1], 'right');
    await waitFor(`${JSON.stringify(set.os)}.every(id => { const o = ${G}.byId.get(id).orders.at(-1); return o && o.k === 'attack' && o.target === ${fly.id}; })`, 2000, 'the attack on the flyer is taken');
    try { await waitFor(`${formsJS(set.os)}.every(t => t === 'f_outrig_d') && ${G}.byId.get(${fly.id}).hp < ${fly.hp}`, 15000, 'walked into reach, anchored and fired'); }
    catch (err) { console.log(await js(`JSON.stringify([${JSON.stringify(set.os)}.map(id => { const e = ${G}.byId.get(id); return [e.t, e.x >> 8, e.y >> 8, e.orders.map(o => o.k), e.modeUntil, e.target]; }), (() => { const w = ${G}.byId.get(${fly.id}); return [w && w.x >> 8, w && w.y >> 8, w && w.hp, w && w.dead]; })()])`)); throw err; }
  } finally {
    await chrome.send('Emulation.clearDeviceMetricsOverride');
    await js('window.__rift && window.__rift.S.ui && document.getElementById("menuQuit").click()').catch(() => {});
  }
});
async function deployTouchRun(width, height, name) {
  await bootTouch(width, height, [1, 2, 3], 'duel', 'deep');
  try {
    const set = await deploySetup();
    await sleep(400);
    const r4 = await rectOf('#card .cmd[data-i="4"]');
    if (!r4 || r4[2] < 44 || r4[3] < 44) throw new Error(`Anchor button ${JSON.stringify(r4)} (44 px at least)`);
    if ((await js(`${U}.hud.slots[4].name`)) !== 'Anchor') throw new Error('slot 4 is not Anchor');
    // a hold shows the tooltip and the anchored reach (ADVANCED.md 8.3) and switches nothing
    await touch('touchStart', [[r4[0], r4[1]]]);
    await sleep(650);
    const held = await js(`[document.getElementById('tip').hidden ? '' : document.getElementById('tip').textContent, ${U}.deployPeek()]`);
    await touch('touchEnd', []);
    await sleep(250);
    if (!/Anchor/.test(held[0]) || !/only flyers/.test(held[0]) || !held[1]) throw new Error(`the hold on Anchor ${JSON.stringify(held)}`);
    if (await js(modeSent())) throw new Error('a hold switched');
    await tap(Math.round(width / 2), Math.round(height * 0.25)); // closes the tooltip and is consumed
    await sleep(150);
    // one tap anchors (no aim)
    await tapEl('#card .cmd[data-i="4"]');
    await waitFor(modeSent(`c.dir === 1 && c.ids.length === 2`), 2000, 'a tap sends the switch');
    await waitFor(`${formsJS(set.os)}.every(t => t === 'f_outrig_d')`, 12000, 'both anchored');
    await waitFor(`${U}.hud.slots[4] && ${U}.hud.slots[4].name === 'Pack'`, 2000, 'Pack');
    await shot(`deploy-touch-anchored-${name}`);
    await tapEl('#card .cmd[data-i="4"]');
    await waitFor(modeSent(`c.dir === -1`), 2000, 'a tap packs');
    await waitFor(`${formsJS(set.os)}.every(t => t === 'f_outrig')`, 12000, 'both packed');
  } finally {
    await endTouch();
  }
}
await step('touch: deploy on a phone (ADVANCED.md 4.4): the Anchor button (44 px), a hold shows what anchoring does and the anchored reach and switches nothing, one tap anchors, the button turns to Pack, one tap packs (phone landscape)', () => deployTouchRun(844, 390, 'phone'));
await step('touch: deploy on a phone held upright: the same steps (phone portrait)', () => deployTouchRun(390, 844, 'phone-portrait'));
await step('touch: deploy on an iPad: the same steps (iPad landscape)', () => deployTouchRun(1180, 820, 'ipad'));

// ---------------------------------------------------------------- Lie low (H1, docs/AUTOMATION.md 4.2-4.5)
/** two Riflemen of the local seat in front of its hub, selected; two enemy Riflemen lying low 7 tiles further on (in
 *  sight, beyond contact, far from the hub; they hold their fire) */
const veilSetup = () => js(`(() => { const S = window.__rift.S, g = S.session.game, seat = S.session.seat, h = ${hubJS}, T = window.__rift.simTest;
  const foe = g.players.findIndex((p, i) => i !== seat && p.team !== g.players[seat].team);
  const at = (dx, dy) => [h.x + dx * 256, h.y + dy * 256];
  const rs = [0, 1].map((k) => T.spawnUnit(g, 'f_rifle', seat, ...at(5 + 1.2 * k, 4)));
  const es = [0, 1].map((k) => { const e = T.spawnUnit(g, 'f_rifle', foe, ...at(12.5 + 1.2 * k, 4)); e.orders.push({ k: 'hold' }); e.stillSince = g.tick - 200; e.veil = g.tick - 100; e.seen = 0; e.cd = 1e9; return e; });
  T.recount(g);
  localStorage.removeItem('rift.veil.v1');
  S.ui.veilPrefs = null;
  S.ui.setSelection(rs.map((e) => e.id));
  S.ui.centerOn(h.x + 9 * 256, h.y + 4 * 256);
  return { rs: rs.map((e) => e.id), es: es.map((e) => e.id) }; })()`);
const veilJS = (ids) => `${JSON.stringify(ids)}.map(id => window.__rift.S.session.game.byId.get(id)).every(e => e && !e.dead && e.veil > 0)`;
const shimmerAt = (id) => js(`(() => { const ui = window.__rift.S.ui, e = ui.session.game.byId.get(${id}); return ui.toScreen(e.x, e.y); })()`);
const inspectSays = () => js(`(() => { const b = document.getElementById('inspect'); return b && !b.hidden ? [b.dataset.kind, b.textContent] : null; })()`);
await step('lie low by keyboard and mouse (AUTOMATION.md 4.4): H on two Riflemen in a Deep Tier game, after 5 s they lie low (the card line, the one-time tip), an enemy lying low cannot be picked, its shimmer text on hover', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 850, deviceScaleFactor: 1, mobile: false });
  const S = 'window.__rift.S', G = `${S}.session.game`, UI = `${S}.ui`;
  try {
    await chrome.send('Page.navigate', { url: 'about:blank' });
    await sleep(300);
    await open('#debug');
    await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
    await js(`localStorage.setItem('rift.faction', 'forge'); localStorage.setItem('rift.map', 'duel')`);
    await js(`(() => { const R = window.__rift; R.SK.rows = null; R.SK.map = 'duel'; R.SK.tech = 'deep'; R.openSkirmish(); R.startSkirmish(); })()`);
    await waitFor(`${S}.session && ${G}.tick > 20 && !document.getElementById("hud").hidden`, 15000, 'Deep Tier skirmish');
    await js(`(() => { const g = ${G}; for (const p of g.players) if (p.seat !== ${S}.session.seat) p.ai = null; })()`);
    const set = await veilSetup();
    await sleep(300);
    // the Hold tooltip names Lie low in a Deep Tier game
    if (!/lie low after 5 s on Hold/.test(await js(`${UI}.hud.slots[2].tipx`))) throw new Error('the Hold tooltip has no Lie low line');
    await key('h');
    await waitFor(veilJS(set.rs), 9000, 'both Riflemen lie low');
    await waitFor(`[...document.querySelectorAll('#alerts .alert'), document.querySelector('#stripMsg span')].some(a => a && /Riflemen on Hold are lying low/.test(a.textContent))`, 3000, 'the one-time tip');
    await js(`${UI}.setSelection([${set.rs[0]}])`);
    await waitFor(`/Lying low: hidden until it moves/.test(${UI}.hud.panelEl.textContent)`, 3000, 'the card line');
    await shot('veil-mouse-own');
    await js(`${UI}.setSelection(${JSON.stringify(set.rs)})`);
    if ((await js(`localStorage.getItem('rift.veil.v1')`)) !== '{"tip":true}') throw new Error('the tip flag is not saved');
    // the enemy shimmer: never picked; hovering it shows its text, moving off hides it
    await waitFor(`${UI}.renderer.shimmer && ${UI}.renderer.shimmer.length === 2`, 3000, 'two shimmers drawn');
    const p = await shimmerAt(set.es[0]);
    if (await js(`!!${UI}.pick(${p[0]}, ${p[1]})`)) throw new Error('a hidden enemy was picked');
    await mouse('mouseMoved', p[0], p[1]);
    await waitFor(`(() => { const b = document.getElementById('inspect'); return !b.hidden && b.dataset.kind === 'shimmer'; })()`, 2000, 'the shimmer card on hover');
    const said = await inspectSays();
    if (!/Towers, main buildings, Fitters, Grafters and Cantors reveal it/.test(said[1])) throw new Error(`shimmer text ${JSON.stringify(said)}`);
    await shot('veil-mouse-shimmer');
    await mouse('mouseMoved', 200, 200);
    await waitFor(`document.getElementById('inspect').hidden`, 2000, 'the card hides off the shimmer');
    // a right click on it is an attack-move to that point (never naming the hidden unit); the cursor shows the attack
    await js(`window.__sent = []; const s0 = ${S}.session.send.bind(${S}.session); ${S}.session.send = (c) => { window.__sent.push(c); s0(c); }`);
    await key('s');
    await mouse('mouseMoved', p[0], p[1]);
    await waitFor(`${UI}.canvas.style.cursor === 'crosshair'`, 2000, 'the attack cursor over the shimmer');
    await mouse('mousePressed', p[0], p[1], 'right'); await mouse('mouseReleased', p[0], p[1], 'right');
    await waitFor(`window.__sent.some(c => c.t === 'attack' && Number.isInteger(c.x) && !c.target)`, 2000, 'a right click on a shimmer sends an attack-move');
    if (await js(`window.__sent.some(c => c.t === 'smart' || c.t === 'move')`)) throw new Error('a right click on a shimmer sent a move');
    if (await js(`window.__sent.some(c => c.target && ${JSON.stringify(set.es)}.includes(c.target))`)) throw new Error('an order named the hidden enemy');
  } finally {
    await js('window.__rift && window.__rift.S.ui && document.getElementById("menuQuit").click()').catch(() => {});
    await chrome.send('Emulation.clearDeviceMetricsOverride');
  }
});
async function veilTouchRun(width, height, name) {
  await bootTouch(width, height, [1, 2, 3], 'duel', 'deep');
  try {
    const set = await veilSetup();
    await sleep(400);
    const r2 = await rectOf('#card .cmd[data-i="2"]');
    if (!r2 || r2[2] < 44 || r2[3] < 44) throw new Error(`Hold button ${JSON.stringify(r2)} (44 px at least)`);
    await tapEl('#card .cmd[data-i="2"]');
    await waitFor(`window.__sent.some(c => c.t === 'hold')`, 2000, 'a tap on Hold sends it');
    await waitFor(veilJS(set.rs), 9000, 'both Riflemen lie low');
    // the one-time tip shows on a touch screen too (a phone's strip, a tablet's alerts; gameplay review H1 1)
    await waitFor(`[...document.querySelectorAll('#alerts .alert'), document.querySelector('#stripMsg span')].some(a => a && /Riflemen on Hold are lying low/.test(a.textContent))`, 3000, 'the one-time tip');
    if ((await js(`localStorage.getItem('rift.veil.v1')`)) !== '{"tip":true}') throw new Error('the tip flag is not saved');
    await waitFor(`/Lying low: hidden until it moves/.test(${U}.hud.panelHTML([${U}.session.game.byId.get(${set.rs[0]})]))`, 3000, 'the card line');
    await waitFor(`${U}.renderer.shimmer && ${U}.renderer.shimmer.length === 2`, 3000, 'two shimmers drawn');
    await shot(`veil-touch-own-${name}`);
    // a touch hold on the shimmer: the info card with its text (never the unit's card)
    const p = await shimmerAt(set.es[0]);
    await touch('touchStart', [[p[0], p[1]]]);
    await waitFor(`(() => { const b = document.getElementById('inspect'); return !b.hidden && b.dataset.kind === 'shimmer'; })()`, 2000, 'the shimmer card on a hold');
    const said = await inspectSays();
    await shot(`veil-touch-shimmer-${name}`);
    await touch('touchEnd', []);
    await sleep(200);
    if (!/Towers, main buildings, Fitters, Grafters and Cantors reveal it/.test(said[1])) throw new Error(`shimmer text ${JSON.stringify(said)}`);
    if (await js(`window.__sent.some(c => c.target && ${JSON.stringify(set.es)}.includes(c.target))`)) throw new Error('an order named the hidden enemy');
    // with nothing of yours selected, a tap on the shimmer opens the same card (and orders nothing)
    await js(`${U}.hud.hideInspect(); ${U}.setSelection([])`);
    await sleep(200);
    const n0 = await js('window.__sent.length');
    await tap(p[0], p[1]);
    await waitFor(`(() => { const b = document.getElementById('inspect'); return !b.hidden && b.dataset.kind === 'shimmer'; })()`, 2000, 'the shimmer card on a tap');
    if ((await js('window.__sent.length')) !== n0) throw new Error('a tap on a shimmer sent an order');
    // with the Riflemen selected, a tap on the shimmer attack-moves them there (never a plain move, never its id)
    await js(`${U}.hud.hideInspect(); ${U}.setSelection(${JSON.stringify(set.rs)})`);
    await sleep(400); // (past the double-tap window of the tap above)
    await tap(p[0], p[1]);
    await waitFor(`window.__sent.slice(${n0}).some(c => c.t === 'attack' && Number.isInteger(c.x) && !c.target)`, 2000, 'a tap on a shimmer sends an attack-move');
    if (await js(`window.__sent.slice(${n0}).some(c => c.t === 'smart' || c.t === 'move' || (c.target && ${JSON.stringify(set.es)}.includes(c.target)))`)) throw new Error('a tap on a shimmer sent a move or named the hidden enemy');
    // an enemy's info card (opened while it was seen) closes once it is hidden from you: its health would stay live
    await js(`(() => { const g = ${U}.session.game, e = g.byId.get(${set.es[1]}); if (e.veil && !e.dead) ${U}.hud.inspect(e, ${p[0]}, ${p[1]}); return true; })()`);
    await waitFor(`document.getElementById('inspect').hidden || document.getElementById('inspect').dataset.kind !== 'info'`, 2000, 'the info card of a hidden enemy closes');
  } finally {
    await endTouch();
  }
}
await step('touch: lie low on a phone (AUTOMATION.md 4.4): the Hold button (44 px), the units lie low with the card line and the one-time tip, a hold on an enemy shimmer shows its text, a tap with nothing selected, a tap with units selected attack-moves (phone landscape)', () => veilTouchRun(844, 390, 'phone'));
await step('touch: lie low on an iPad: the same steps (iPad landscape)', () => veilTouchRun(1180, 820, 'ipad'));
// ---------------------------------------------------------------- siege: the Heliostat's Unfold and Fold, markers (Deep Tier M6)
/** two Heliostats of the local seat in front of its hub, selected; an enemy shell in flight over the screen centre */
const siegeSetup = () => js(`(() => { const S = window.__rift.S, g = S.session.game, seat = S.session.seat, h = ${hubJS}, T = window.__rift.simTest;
  const at = (dx, dy) => [h.x + dx * 256, h.y + dy * 256];
  const hs = [0, 1].map((k) => T.spawnUnit(g, 'l_helio', seat, ...at(4 + 1.5 * k, 4)));
  T.recount(g);
  const foe = g.players.find(p => p.seat !== seat).seat;
  const [mx, my] = at(5, 7);
  g.hits.push({ id: ++g.hitN, t0: g.tick, at: g.tick + 20 * 60, owner: foe, type: 'f_breaker', upw: 0, x: mx, y: my, r: 256, full: 102, zone: null });
  S.ui.setSelection(hs.map((e) => e.id));
  S.ui.centerOn(h.x + 5 * 256, h.y + 5 * 256);
  return { hs: hs.map((e) => e.id), far: at(10, 6) }; })()`);
/** an enemy Gun Turret whose edge is 8 tiles beyond the Heliostat farthest along x (in the beam's reach, out of the
 *  turret's own 7, in its sight); returns its id */
const siegeTower = (set, G) => js(`(() => { const g = ${G}, T = window.__rift.simTest, seat = window.__rift.S.session.seat;
  const hs = ${JSON.stringify(set.hs)}.map(id => g.byId.get(id)), n = hs.reduce((a, b) => (b.x > a.x ? b : a));
  const foe = g.players.find(p => p.seat !== seat).seat;
  const tw = T.spawnBuilding(g, 'f_turret', foe, Math.floor((n.x + 9.6 * 256) / 256) - 1, Math.floor(n.y / 256) - 1, true);
  T.recount(g);
  return tw.id; })()`);
/** the folded Heliostats were ordered onto the turret: an attack on it at the front (or behind the switch), then both
 *  unfold where they stand (it is in the beam's reach) and the turret is hit (M6 review: never a walk to glint range) */
async function siegeOnTower(set, G) {
  await waitFor(`${JSON.stringify(set.hs)}.every(id => { const e = ${G}.byId.get(id); return e.orders.some(o => o.k === 'attack' && o.target === ${set.tw}); })`, 2000, 'an attack order on the turret');
  await waitFor(`${formsJS(set.hs)}.every(t => t === 'l_helio_d')`, 12000, 'both unfolded in reach of the turret');
  await waitFor(`(() => { const t = ${G}.byId.get(${set.tw}); return !t || t.dead || t.hp < 300; })()`, 8000, 'the beam hits the turret');
}
await step('siege by keyboard and mouse (ADVANCED.md 4.3, 8.4, M6): slot 4 Unfold with D, hovering it shows the unfolded reach, D unfolds both Heliostats, the button reads Fold, a right-click move folds them first; an enemy shell marker is drawn; a right-click on an enemy turret unfolds them in its reach', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 850, deviceScaleFactor: 1, mobile: false });
  const S = 'window.__rift.S', G = `${S}.session.game`, UI = `${S}.ui`;
  try {
    await chrome.send('Page.navigate', { url: 'about:blank' });
    await sleep(300);
    await open('#debug');
    await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
    await js(`localStorage.setItem('rift.faction', 'lumen'); localStorage.setItem('rift.map', 'duel')`);
    await js(`(() => { const R = window.__rift; R.SK.rows = null; R.SK.map = 'duel'; R.SK.tech = 'deep'; R.openSkirmish(); R.startSkirmish(); })()`);
    await waitFor(`${S}.session && ${G}.tick > 20 && !document.getElementById("hud").hidden`, 15000, 'Deep Tier skirmish');
    await js(`(() => { const g = ${G}; for (const p of g.players) if (p.seat !== ${S}.session.seat) p.ai = null;
      window.__sent = []; const s0 = ${S}.session.send.bind(${S}.session); ${S}.session.send = (c) => { window.__sent.push(c); s0(c); }; })()`);
    if ((await js(`${G}.players[${S}.session.seat].faction`)) !== 'lumen') throw new Error('not a Lumen seat');
    const set = await siegeSetup();
    await sleep(500);
    const marks = await js(`${UI}.renderer.castStat && ${UI}.renderer.castStat.marks`);
    if (!(marks >= 1)) throw new Error(`the enemy shell marker is not drawn (${marks})`);
    const face = await js(`(() => { const s = ${UI}.hud.slots[4], b = document.querySelector('#card .cmd[data-i="4"]'); return s && b ? [s.name, b.querySelector('kbd').textContent, !!b.querySelector('img')] : null; })()`);
    if (!face || face[0] !== 'Unfold' || face[1] !== 'D' || !face[2]) throw new Error(`Unfold button ${JSON.stringify(face)}`);
    const r4 = await rectOf('#card .cmd[data-i="4"]');
    await mouse('mouseMoved', r4[0], r4[1]);
    await waitFor(`${UI}.deployPeek()`, 2000, 'the unfolded reach shows on hover');
    await shot('siege-mouse-peek');
    await mouse('mouseMoved', 700, 300);
    await sleep(150);
    await key('d');
    await waitFor(modeSent(`c.dir === 1 && c.ids.length === 2 && !c.q`), 2000, 'D sends Unfold');
    await waitFor(`${formsJS(set.hs)}.every(t => t === 'l_helio_d')`, 12000, 'both unfolded');
    await waitFor(`${UI}.hud.slots[4] && ${UI}.hud.slots[4].name === 'Fold'`, 2000, 'the button reads Fold');
    await shot('siege-mouse-unfolded');
    const p = await js(`${UI}.toScreen(${set.far[0]}, ${set.far[1]})`);
    await mouse('mousePressed', p[0], p[1], 'right');
    await mouse('mouseReleased', p[0], p[1], 'right');
    await waitFor(`${JSON.stringify(set.hs)}.every(id => { const e = ${G}.byId.get(id); return e.orders[0] && e.orders[0].k === 'mode' && e.orders[1]; })`, 2000, 'a fold in front of the move');
    await waitFor(`${formsJS(set.hs)}.every(t => t === 'l_helio')`, 8000, 'folded for the move');
    // a right-click on the enemy turret: the folded Heliostats take it (their glint never hits a structure) and unfold
    await waitFor(`${JSON.stringify(set.hs)}.every(id => !${G}.byId.get(id).orders.length)`, 8000, 'the move done');
    set.tw = await siegeTower(set, G);
    await sleep(300);
    const q = await js(`(() => { const t = ${G}.byId.get(${set.tw}); return ${UI}.toScreen(t.x, t.y); })()`);
    await mouse('mousePressed', q[0], q[1], 'right');
    await mouse('mouseReleased', q[0], q[1], 'right');
    await siegeOnTower(set, G);
    await shot('siege-mouse-tower');
  } finally {
    await chrome.send('Emulation.clearDeviceMetricsOverride');
    await js('window.__rift && window.__rift.S.ui && document.getElementById("menuQuit").click()').catch(() => {});
  }
});
async function siegeTouchRun(width, height, name) {
  await bootTouch(width, height, [1, 2, 3], 'duel', 'deep', 'lumen');
  try {
    const set = await siegeSetup();
    await sleep(400);
    const r4 = await rectOf('#card .cmd[data-i="4"]');
    if (!r4 || r4[2] < 44 || r4[3] < 44) throw new Error(`Unfold button ${JSON.stringify(r4)} (44 px at least)`);
    if ((await js(`${U}.hud.slots[4].name`)) !== 'Unfold') throw new Error('slot 4 is not Unfold');
    await touch('touchStart', [[r4[0], r4[1]]]);
    await sleep(650);
    const held = await js(`[document.getElementById('tip').hidden ? '' : document.getElementById('tip').textContent, ${U}.deployPeek()]`);
    await touch('touchEnd', []);
    await sleep(250);
    if (!/Unfold/.test(held[0]) || !/structures/.test(held[0]) || !held[1]) throw new Error(`the hold on Unfold ${JSON.stringify(held)}`);
    if (await js(modeSent())) throw new Error('a hold switched');
    await tap(Math.round(width / 2), Math.round(height * 0.25));
    await sleep(150);
    await tapEl('#card .cmd[data-i="4"]');
    await waitFor(modeSent(`c.dir === 1 && c.ids.length === 2`), 2000, 'a tap sends Unfold');
    await waitFor(`${formsJS(set.hs)}.every(t => t === 'l_helio_d')`, 12000, 'both unfolded');
    await waitFor(`${U}.hud.slots[4] && ${U}.hud.slots[4].name === 'Fold'`, 2000, 'Fold');
    await shot(`siege-touch-unfolded-${name}`);
    await tapEl('#card .cmd[data-i="4"]');
    await waitFor(modeSent(`c.dir === -1`), 2000, 'a tap folds');
    await waitFor(`${formsJS(set.hs)}.every(t => t === 'l_helio')`, 12000, 'both folded');
    // a tap on the enemy turret orders the folded Heliostats onto it (the tap reads as an order: they can take it)
    set.tw = await siegeTower(set, `${U}.game`);
    await js(`(() => { const t = ${U}.game.byId.get(${set.tw}); ${U}.centerOn(t.x, t.y); })()`);
    await sleep(300);
    const q = await js(`(() => { const t = ${U}.game.byId.get(${set.tw}); return ${U}.toScreen(t.x, t.y); })()`);
    await tap(Math.round(q[0]), Math.round(q[1]));
    await siegeOnTower(set, `${U}.game`);
    await shot(`siege-touch-tower-${name}`);
  } finally {
    await endTouch();
  }
}
await step('touch: siege on a phone (ADVANCED.md 4.3, M6): the Unfold button (44 px), a hold shows what unfolding does and the unfolded reach and switches nothing, one tap unfolds, the button turns to Fold, one tap folds, a tap on an enemy turret unfolds them in its reach (phone landscape)', () => siegeTouchRun(844, 390, 'phone'));
await step('touch: siege on a phone held upright: the same steps (phone portrait)', () => siegeTouchRun(390, 844, 'phone-portrait'));
await step('touch: siege on an iPad: the same steps (iPad landscape)', () => siegeTouchRun(1180, 820, 'ipad'));
// ---------------------------------------------------------------- pinnacle powers (Deep Tier M7, docs/ADVANCED.md 4.1-4.3, 8.1)
/** a Dockbarge, a Gloriole and a Rootmaw of the local seat in front of its hub and an enemy Rifleman clump 6 tiles
 *  beyond (the sim's test hooks; any seat may hold any type there), the Dockbarge selected. The Rootmaw stands with 2
 *  Riflemen in Shed Thorns' reach (its own trigger needs 4); the Gloriole has none in Flare's reach until near() */
const pinnSetup = () => js(`(() => { const S = window.__rift.S, g = S.session.game, seat = S.session.seat, h = ${hubJS}, T = window.__rift.simTest;
  const at = (dx, dy) => [h.x + dx * 256, h.y + dy * 256];
  const d = T.spawnUnit(g, 'f_dock', seat, ...at(4, 4)), l = T.spawnUnit(g, 'l_lode', seat, ...at(4, 6.5)), m = T.spawnUnit(g, 't_rootmaw', seat, ...at(7, 5));
  const foe = g.players.find(p => p.seat !== seat).seat;
  const rs = [0, 1, 2, 3].map((k) => T.spawnUnit(g, 'f_rifle', foe, ...at(10 + (k % 2), 4 + Math.floor(k / 2))));
  for (const e of rs.concat([d, l, m])) { e.orders.push({ k: 'hold' }); e.cd = 1e6; }
  T.recount(g);
  window.__pinnNear = () => { const e = T.spawnUnit(g, 'f_rifle', foe, ...at(5.5, 6.5)); e.orders.push({ k: 'hold' }); e.cd = 1e6; T.recount(g); return e.id; };
  S.ui.setSelection([d.id]);
  S.ui.centerOn(h.x + 7 * 256, h.y + 5 * 256);
  return { d: d.id, l: l.id, m: m.id, r: at(10.5, 4.5) }; })()`);
const powerSent = (ab, pred = 'true') => `window.__sent.some(c => c.t === 'cast' && c.ab === '${ab}' && ${pred})`;
/** (M7 review) a self power pressed with no enemy in reach is refused on the client: nothing is sent, the message
 *  says why, the cooldown is kept */
async function refusedPress(U, id, ab, press) {
  const before = await js(`window.__sent.length`);
  await press();
  await waitFor(`${U}.hud.msgs.some(m => m.text === 'No enemy in reach')`, 2000, `${ab} with nothing in reach: "No enemy in reach"`);
  await sleep(300);
  if (await js(`window.__sent.slice(${before}).some(c => c.t === 'cast' && c.ab === '${ab}')`)) throw new Error(`${ab} was sent with nothing in reach`);
  if (await js(`(() => { const e = ${U}.game.byId.get(${id}); return !!(e.ready && e.ready.${ab} > ${U}.game.tick); })()`)) throw new Error(`${ab} spent its cooldown`);
  await js(`${U}.hud.msgs.length = 0`);
}
await step('pinnacle powers by keyboard and mouse (ADVANCED.md 4.1-4.3, 8.1, M7): slot 6 Broadside (E) on the Dockbarge arms the aim, a click fires it and its marker is drawn; the button shows the cooldown; E on the Gloriole with nothing in reach is refused, with an enemy near it flares at once; E on the Rootmaw sheds thorns; the Gloriole card says whether Covering Light is on', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 850, deviceScaleFactor: 1, mobile: false });
  const S = 'window.__rift.S', G = `${S}.session.game`, UI = `${S}.ui`;
  try {
    await chrome.send('Page.navigate', { url: 'about:blank' });
    await sleep(300);
    await open('#debug');
    await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
    await js(`localStorage.setItem('rift.faction', 'forge'); localStorage.setItem('rift.map', 'duel')`);
    await js(`(() => { const R = window.__rift; R.SK.rows = null; R.SK.map = 'duel'; R.SK.tech = 'deep'; R.openSkirmish(); R.startSkirmish(); })()`);
    await waitFor(`${S}.session && ${G}.tick > 20 && !document.getElementById("hud").hidden`, 15000, 'Deep Tier skirmish');
    await js(`(() => { const g = ${G}; for (const p of g.players) if (p.seat !== ${S}.session.seat) p.ai = null;
      window.__sent = []; const s0 = ${S}.session.send.bind(${S}.session); ${S}.session.send = (c) => { window.__sent.push(c); s0(c); }; })()`);
    const set = await pinnSetup();
    await sleep(400);
    const face = await js(`(() => { const s = ${UI}.hud.slots[6], b = document.querySelector('#card .cmd[data-i="6"]'); return s && b ? [s.name, b.querySelector('kbd').textContent, !!b.querySelector('img')] : null; })()`);
    if (!face || face[0] !== 'Broadside' || face[1] !== 'E' || !face[2]) throw new Error(`Broadside button ${JSON.stringify(face)}`);
    await key('e');
    await waitFor(`${UI}.mode && ${UI}.mode.k === 'cast' && ${UI}.mode.ab === 'broadside'`, 2000, 'E arms Broadside');
    const p = await js(`${UI}.toScreen(${set.r[0]}, ${set.r[1]})`);
    await mouse('mouseMoved', p[0], p[1]);
    await sleep(250);
    const aim = await js(`${UI}.aimStat`);
    if (!aim || !aim.caster || aim.hits < 4) throw new Error(`aim ${JSON.stringify(aim)}`);
    await shot('pinnacle-mouse-aim');
    await mouse('mousePressed', p[0], p[1]);
    await mouse('mouseReleased', p[0], p[1]);
    await waitFor(powerSent('broadside', `c.ids.includes(${set.d})`), 2000, 'Broadside sent');
    await waitFor(`${G}.hits.some(h => h.ab === 'broadside')`, 4000, 'the shells fly');
    await sleep(200);
    const marks = await js(`${UI}.renderer.castStat && ${UI}.renderer.castStat.marks`);
    if (!(marks >= 1)) throw new Error(`no Broadside marker drawn (${marks})`);
    await shot('pinnacle-mouse-marker');
    await waitFor(`${UI}.hud.slots[6] && ${UI}.hud.slots[6].disabled && /^Ready in/.test(${UI}.hud.slots[6].why)`, 3000, 'the cooldown on the button');
    // the Gloriole: E flares at once (no aim); its card reads Covering Light
    await js(`${UI}.setSelection([${set.l}])`);
    await waitFor(`/Covering Light: (on|off while moving)/.test(document.getElementById('panel').textContent)`, 4000, 'the Covering Light line');
    await waitFor(`/Covering Light: on/.test(document.getElementById('panel').textContent)`, 4000, 'settled: Covering Light on');
    await refusedPress(UI, set.l, 'flare', () => key('e'));
    await js(`window.__pinnNear()`);
    await sleep(150);
    await key('e');
    await waitFor(powerSent('flare', `c.ids.includes(${set.l}) && !c.q`), 2000, 'E sends Flare');
    if (await js(`${UI}.mode`)) throw new Error('Flare armed a mode');
    await waitFor(`${G}.byId.get(${set.l}).ready && ${G}.byId.get(${set.l}).ready.flare > ${G}.tick`, 4000, 'the Gloriole flared');
    await shot('pinnacle-mouse-flare');
    // the Rootmaw: E sheds thorns at the 2 Riflemen beside it (M7 review: no step pressed it)
    await js(`${UI}.setSelection([${set.m}])`);
    await waitFor(`${UI}.hud.slots[6] && ${UI}.hud.slots[6].name === 'Shed Thorns'`, 2000, 'slot 6 is Shed Thorns');
    await key('e');
    await waitFor(powerSent('shed', `c.ids.includes(${set.m}) && !c.q`), 2000, 'E sends Shed Thorns');
    await waitFor(`${G}.byId.get(${set.m}).ready && ${G}.byId.get(${set.m}).ready.shed > ${G}.tick`, 4000, 'the Rootmaw shed its thorns');
    await shot('pinnacle-mouse-shed');
  } finally {
    await chrome.send('Emulation.clearDeviceMetricsOverride');
    await js('window.__rift && window.__rift.S.ui && document.getElementById("menuQuit").click()').catch(() => {});
  }
});
async function pinnTouchRun(width, height, name) {
  await bootTouch(width, height, [1, 2, 3], 'duel', 'deep');
  try {
    const set = await pinnSetup();
    await sleep(400);
    const r6 = await rectOf('#card .cmd[data-i="6"]');
    if (!r6 || r6[2] < 44 || r6[3] < 44) throw new Error(`Broadside button ${JSON.stringify(r6)} (44 px at least)`);
    await tapEl('#card .cmd[data-i="6"]');
    await waitFor(`${U}.mode && ${U}.mode.k === 'cast' && ${U}.mode.ab === 'broadside'`, 2000, 'Broadside armed');
    await sleep(150);
    if ((await modeBarText()) !== 'Broadside: tap a point') throw new Error(`mode bar "${await modeBarText()}"`);
    const p = await js(`${U}.toScreen(${set.r[0]}, ${set.r[1]})`);
    await tap(p[0], p[1]);
    await sleep(150);
    if (await js(powerSent('broadside'))) throw new Error('the first tap fired');
    const pt = await js(`${U}.mode && ${U}.mode.pt`);
    if (!pt) throw new Error('no ring after the first tap');
    await tap(p[0] + 4, p[1] - 3);
    await waitFor(powerSent('broadside', `c.x === ${pt.x} && c.y === ${pt.y}`), 2000, 'the tap inside the ring fires');
    await waitFor(`${U}.game.hits.some(h => h.ab === 'broadside')`, 4000, 'the shells fly');
    await shot(`pinnacle-touch-marker-${name}`);
    // the Gloriole: with nothing in reach a tap is refused; then one tap on Flare sends it
    await js(`${U}.setSelection([${set.l}])`);
    await sleep(300);
    const f6 = await rectOf('#card .cmd[data-i="6"]');
    if (!f6 || f6[2] < 44 || f6[3] < 44) throw new Error(`Flare button ${JSON.stringify(f6)}`);
    if ((await js(`${U}.hud.slots[6].name`)) !== 'Flare') throw new Error('slot 6 is not Flare');
    await refusedPress(U, set.l, 'flare', () => tapEl('#card .cmd[data-i="6"]'));
    await js(`window.__pinnNear()`);
    await sleep(150);
    await tapEl('#card .cmd[data-i="6"]');
    await waitFor(powerSent('flare', `c.ids.includes(${set.l})`), 2000, 'a tap sends Flare');
    if (await js(`${U}.mode`)) throw new Error('Flare armed a mode');
    await shot(`pinnacle-touch-flare-${name}`);
    // the Rootmaw: one tap on Shed Thorns (44 px) sends it
    await js(`${U}.setSelection([${set.m}])`);
    await sleep(300);
    const s6 = await rectOf('#card .cmd[data-i="6"]');
    if (!s6 || s6[2] < 44 || s6[3] < 44) throw new Error(`Shed Thorns button ${JSON.stringify(s6)}`);
    if ((await js(`${U}.hud.slots[6].name`)) !== 'Shed Thorns') throw new Error('slot 6 is not Shed Thorns');
    await tapEl('#card .cmd[data-i="6"]');
    await waitFor(powerSent('shed', `c.ids.includes(${set.m})`), 2000, 'a tap sends Shed Thorns');
    await shot(`pinnacle-touch-shed-${name}`);
  } finally {
    await endTouch();
  }
}
await step('touch: pinnacle powers on a phone (ADVANCED.md 8.3, M7): the Broadside button (44 px), the first tap places the ring, a tap inside fires; Flare is refused with nothing in reach, then goes off with one tap; Shed Thorns with one tap (phone landscape)', () => pinnTouchRun(844, 390, 'phone'));
await step('touch: pinnacle powers on a phone held upright: the same steps (phone portrait)', () => pinnTouchRun(390, 844, 'phone-portrait'));
await step('touch: pinnacle powers on an iPad: the same steps (iPad landscape)', () => pinnTouchRun(1180, 820, 'ipad'));
// ---------------------------------------------------------------- Base Autonomy, Upkeep (docs/AUTOMATION.md 5.6, 6)
/** a second Command Yard at the nearest expansion and 12 more Engineers mining at the main base (spare for Take) */
const autoSetup = () => js(`(() => { const R = window.__rift, S = R.S, g = S.session.game, seat = S.session.seat, st = g.map.starts[seat];
  const B = g.map.bases.filter(b => !g.map.starts.some(t => t.x === b.x && t.y === b.y)).sort((a, b) => ((a.x - st.x) ** 2 + (a.y - st.y) ** 2) - ((b.x - st.x) ** 2 + (b.y - st.y) ** 2))[0];
  const h2 = R.simTest.spawnBuilding(g, 'f_hub', seat, B.x - 2, B.y - 2, true);
  const main = g.ents.find(e => !e.dead && e.owner === seat && e.t === 'f_hub' && e !== h2);
  const node = g.ents.find(e => e.t === 'ore' && (e.x - main.x) ** 2 + (e.y - main.y) ** 2 < (8 * 256) ** 2);
  const ids = [];
  for (let i = 0; i < 12; i++) ids.push(R.simTest.spawnUnit(g, 'f_worker', seat, main.x + 768, main.y + 768).id);
  R.simTest.recount(g);
  g.players[seat].ore = 2000;
  S.session.send({ t: 'gather', ids, target: node.id });
  return h2.id; })()`);
const autoSent = (pred) => `window.__sent.some(c => ${pred})`;
/** the selection panel shows all of a governed hub's card: its training queue inside the panel, nothing cut off */
async function panelFits(what) {
  const r = await js(`(() => { const p = document.getElementById('panel'); const q = p.querySelector('.queue'); const pr = p.getBoundingClientRect(), qr = q ? q.getBoundingClientRect() : null;
    return { client: p.clientHeight, scroll: p.scrollHeight, q: qr && [Math.round(qr.top), Math.round(qr.bottom)], panel: [Math.round(pr.top), Math.round(pr.bottom)], n: q ? q.children.length : 0, gov: !!p.querySelector('.gov'), low: Math.round(Math.max(...[...p.querySelectorAll('.info > *')].map(e => e.getBoundingClientRect().bottom))), pad: parseFloat(getComputedStyle(p).paddingBottom) }; })()`);
  // every line ends above the panel's bottom padding (scrollHeight may round 1 px up)
  if (!r.gov || r.n < 5 || r.scroll > r.client + 1 || r.low > r.panel[1] - 1 - r.pad) throw new Error(`${what}: the hub card does not fit the panel ${JSON.stringify(r)}`);
}
await step('autonomy by keyboard and mouse (AUTOMATION.md 6.1): U on a Command Yard opens the sub-card, U sets Upkeep, the status lines and the badge, G adds funds (+100 bases in the top bar), T takes spare workers, a click on Defend (A3: its lines, flux funds), U lowers it, a click on Off, Esc, the pause-menu settings', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 850, deviceScaleFactor: 1, mobile: false });
  const S = 'window.__rift.S', G = `${S}.session.game`, UI = `${S}.ui`;
  try {
    await chrome.send('Page.navigate', { url: 'about:blank' });
    await sleep(300);
    await open('#debug');
    await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
    await js(`localStorage.setItem('rift.faction', 'forge'); localStorage.setItem('rift.map', 'duel'); localStorage.removeItem('rift.auto.v1')`);
    await js(`(() => { const R = window.__rift; R.SK.rows = null; R.SK.map = 'duel'; R.SK.tech = 'classic'; R.openSkirmish(); R.startSkirmish(); })()`);
    await waitFor(`${S}.session && ${G}.tick > 20 && !document.getElementById("hud").hidden`, 15000, 'skirmish');
    await js(`(() => { const g = ${G}; for (const p of g.players) if (p.seat !== ${S}.session.seat) p.ai = null;
      window.__sent = []; const s0 = ${S}.session.send.bind(${S}.session); ${S}.session.send = (c) => { window.__sent.push(c); s0(c); }; })()`);
    if (await js(`window.__sent.some(c => c.t === 'pref')`)) throw new Error('a pref command sent with the settings off');
    const hid = await autoSetup();
    const H = `${G}.byId.get(${hid})`;
    await js(`(() => { ${UI}.setSelection([${hid}]); ${UI}.centerOn(${H}.x, ${H}.y); })()`);
    await sleep(300);
    if (!(await js(`${UI}.hud.slots[11] && ${UI}.hud.slots[11].name === 'Autonomy' && document.querySelector('#card .cmd[data-i="11"] kbd').textContent === 'U' && !!document.querySelector('#card .cmd[data-i="11"] img')`))) throw new Error('no Autonomy button (slot 11, U, an icon) on the Command Yard card');
    await key('u');
    await waitFor(`${UI}.sub === 'auto'`, 2000, 'U opens the sub-card');
    await sleep(150);
    const names = await js(`${UI}.hud.slots.map(s => s ? s.name : '').filter(Boolean).join('|')`);
    if (!/^Autonomy off\|Upkeep\|Defend\|Full\|Add funds \+100 ore\|Take \d+ spare workers\|Surplus: Reinforce\|Back$/.test(names)) throw new Error(`sub-card ${names}`);
    if (await js(`document.querySelector('#card .cmd[data-i="2"]').classList.contains('locked')`)) throw new Error('Defend locked (A3 makes it live)');
    await key('u');
    await waitFor(autoSent(`c.t === 'auto' && c.lv === 1 && c.ids[0] === ${hid}`), 2000, 'U sets Upkeep');
    await waitFor(`${H}.gov && ${H}.gov.lv === 1`, 3000, 'the base is on Upkeep');
    await waitFor(`/Autonomy: Upkeep ●○○/.test(document.getElementById('panel').textContent) && /Now: /.test(document.getElementById('panel').textContent)`, 4000, 'the hub lines in the panel');
    if (!(await js(`document.querySelector('#card .cmd[data-i="1"]').classList.contains('active')`))) throw new Error('Upkeep does not glow');
    await key('g');
    await waitFor(autoSent(`c.t === 'fund' && c.ore === 100`), 2000, 'G adds funds');
    await waitFor(`!document.getElementById('resBases').hidden && /^\\+\\d+ bases$/.test(document.getElementById('resBases').textContent)`, 3000, 'the top bar tag');
    await key('t');
    await waitFor(autoSent(`c.t === 'auto' && c.take === 1`), 2000, 'T takes spare workers');
    await waitFor(`${G}.ents.filter(e => !e.dead && e.gov === ${hid} && e.orders).length >= 4`, 3000, 'spare workers now belong to the base');
    await sleep(1500);
    if (!(await js(`${UI}.renderer && document.getElementById('minimap') !== null`))) throw new Error('no minimap');
    await shot('autonomy-mouse');
    // A3: a click on Defend raises the base; its lines show the garrison, Add funds takes flux too; U lowers it again
    const r2 = await rectOf('#card .cmd[data-i="2"]');
    await mouse('mouseMoved', r2[0], r2[1]);
    await mouse('mousePressed', r2[0], r2[1]);
    await mouse('mouseReleased', r2[0], r2[1]);
    await waitFor(autoSent(`c.t === 'auto' && c.lv === 2 && c.ids[0] === ${hid}`), 2000, 'a click on Defend');
    await waitFor(`${H}.gov && ${H}.gov.lv === 2`, 3000, 'the base is on Defend');
    await waitFor(`/Autonomy: Defend ●●○/.test(document.getElementById('panel').textContent) && /Garrison \\d+\\/12 supply/.test(document.getElementById('panel').textContent)`, 4000, 'the Defend lines in the panel');
    if (!(await js(`document.querySelector('#card .cmd[data-i="2"]').classList.contains('active')`))) throw new Error('Defend does not glow');
    if (!(await js(`/\\+100 ore \\/ \\+50 flux/.test(${UI}.hud.slots[5].name)`))) throw new Error(`Add funds at Defend: ${await js(`${UI}.hud.slots[5].name`)}`);
    await js(`${G}.players[${S}.session.seat].flux = 400`);
    await key('g');
    await waitFor(autoSent(`c.t === 'fund' && c.flux === 50`), 2000, 'G adds flux funds too');
    await waitFor(`${H}.gov.flux > 0`, 3000, 'flux in the base funds');
    await sleep(1200);
    await shot('autonomy-defend-mouse');
    await key('u');
    await waitFor(`${H}.gov && ${H}.gov.lv === 1 && ${H}.gov.flux === 0`, 3000, 'U lowers the base to Upkeep');
    // your own queue of 5 at the governed hub, and your own rally: the panel still shows the whole queue (1400x850, 1280x720)
    await key('Escape');
    await waitFor(`!${UI}.sub`, 1000, 'Esc to the main card');
    for (let i = 0; i < 5; i++) { await key('e'); await sleep(80); }
    await js(`${S}.session.send({ t: 'rally', ids: [${hid}], x: ${H}.x + 1024, y: ${H}.y })`);
    await waitFor(`${H}.queue.length >= 5 && ${H}.gov.byYou === 1`, 3000, 'five Engineers queued by hand and a rally');
    await sleep(1200);
    await panelFits('1400x850');
    await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
    await sleep(800);
    await panelFits('1280x720');
    await shot('autonomy-mouse-queue');
    await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 850, deviceScaleFactor: 1, mobile: false });
    await sleep(500);
    await key('u');
    await waitFor(`${UI}.sub === 'auto'`, 2000, 'U opens the sub-card again');
    await sleep(200);
    // a click on Off: the base lets go and the funds go back
    const r0 = await rectOf('#card .cmd[data-i="0"]');
    await mouse('mouseMoved', r0[0], r0[1]);
    await mouse('mousePressed', r0[0], r0[1]);
    await mouse('mouseReleased', r0[0], r0[1]);
    await waitFor(autoSent(`c.t === 'auto' && c.lv === 0`), 2000, 'a click on Off');
    await waitFor(`!${H}.gov && document.getElementById('resBases').hidden`, 3000, 'Off releases the funds');
    await key('Escape');
    await waitFor(`!${UI}.sub`, 1000, 'Esc leaves the sub-card');
    // the pause menu's Automation settings send a pref with the target state, stored for the next game
    await js(`document.getElementById('menuBtn').click()`);
    await waitFor(`!document.getElementById('menu').hidden && !document.getElementById('autoRow').hidden`, 2000, 'the Automation row');
    await js(`document.getElementById('menuWork').click()`);
    await waitFor(autoSent(`c.t === 'pref' && c.k === 'work' && c.on === true`), 2000, 'Back to work sent');
    if (!(await js(`JSON.parse(localStorage.getItem('rift.auto.v1')).work === true && document.getElementById('menuWork').classList.contains('on')`))) throw new Error('setting not stored');
    await js(`document.getElementById('menuResume').click()`);
    await js(`localStorage.removeItem('rift.auto.v1')`);
  } finally {
    await chrome.send('Emulation.clearDeviceMetricsOverride');
    await js('window.__rift && window.__rift.S.ui && document.getElementById("menuQuit").click()').catch(() => {});
  }
});
await step('full by keyboard and mouse (AUTOMATION.md 5.6, 6.1, phase A4): F once arms (the confirmation line, nothing sent), F again sets Full, the lines (Army n/40, Surplus), E cycles Surplus (the face shows the state it sets), a click sets Attack waves and its status, U lowers it to Upkeep, the end screen line', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 850, deviceScaleFactor: 1, mobile: false });
  const S = 'window.__rift.S', G = `${S}.session.game`, UI = `${S}.ui`;
  try {
    await chrome.send('Page.navigate', { url: 'about:blank' });
    await sleep(300);
    await open('#debug');
    await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
    await js(`localStorage.setItem('rift.faction', 'forge'); localStorage.setItem('rift.map', 'duel'); localStorage.removeItem('rift.auto.v1')`);
    await js(`(() => { const R = window.__rift; R.SK.rows = null; R.SK.map = 'duel'; R.SK.tech = 'classic'; R.openSkirmish(); R.startSkirmish(); })()`);
    await waitFor(`${S}.session && ${G}.tick > 20 && !document.getElementById("hud").hidden`, 15000, 'skirmish');
    await js(`(() => { const g = ${G}; for (const p of g.players) if (p.seat !== ${S}.session.seat) p.ai = null;
      window.__sent = []; const s0 = ${S}.session.send.bind(${S}.session); ${S}.session.send = (c) => { window.__sent.push(c); s0(c); }; })()`);
    const hid = await autoSetup();
    const H = `${G}.byId.get(${hid})`;
    await js(`(() => { ${UI}.setSelection([${hid}]); ${UI}.centerOn(${H}.x, ${H}.y); })()`);
    await sleep(300);
    await key('u');
    await waitFor(`${UI}.sub === 'auto'`, 2000, 'U opens the sub-card');
    await sleep(150);
    if (!(await js(`document.querySelector('#card .cmd[data-i="3"] kbd').textContent === 'F' && !!document.querySelector('#card .cmd[data-i="3"] img')`))) throw new Error('Full (slot 3, F, an icon)');
    if (!(await js(`document.querySelector('#card .cmd[data-i="7"]').classList.contains('locked')`))) throw new Error('Surplus should wait for a base on Full');
    await key('f');
    await sleep(300);
    if (await js(`window.__sent.some(c => c.t === 'auto' && c.lv === 3)`)) throw new Error('one F press sent Full');
    await waitFor(`/build, research and fight with its own funds/.test(document.body.textContent)`, 2000, 'the confirmation line');
    await key('f');
    await waitFor(autoSent(`c.t === 'auto' && c.lv === 3 && c.ids[0] === ${hid}`), 2000, 'F F sets Full');
    await waitFor(`${H}.gov && ${H}.gov.lv === 3`, 3000, 'the base is on Full');
    await waitFor(`/Autonomy: Full ●●●/.test(document.getElementById('panel').textContent) && /Army \\d+\\/40 supply · Surplus: Keep/.test(document.getElementById('panel').textContent)`, 5000, 'the Full lines in the panel');
    if (!(await js(`document.querySelector('#card .cmd[data-i="3"]').classList.contains('active')`))) throw new Error('Full does not glow');
    if (!(await js(`${UI}.hud.slots[11] ? true : ${UI}.hud.slots[7].name === 'Surplus: Reinforce'`))) throw new Error('Surplus face');
    await key('e');
    await waitFor(autoSent(`c.t === 'auto' && c.surplus === 1`), 2000, 'E sets Reinforce');
    await waitFor(`${H}.gov.sp === 1 && ${UI}.hud.slots[7].name === 'Surplus: Attack waves' && /Surplus: Reinforce/.test(document.getElementById('panel').textContent)`, 3000, 'the face shows the next state');
    const r7 = await rectOf('#card .cmd[data-i="7"]');
    await mouse('mouseMoved', r7[0], r7[1]);
    await mouse('mousePressed', r7[0], r7[1]);
    await mouse('mouseReleased', r7[0], r7[1]);
    await waitFor(autoSent(`c.t === 'auto' && c.surplus === 2`), 2000, 'a click sets Attack waves');
    await waitFor(`/Surplus: Attack waves/.test(document.getElementById('panel').textContent)`, 8000, 'the Attack waves line');
    await sleep(1000);
    await shot('full-mouse');
    // leaving Full takes two presses while the base has an army (A4 review): give it one, U once arms, U again lowers
    await js(`(() => { const R = window.__rift, g = ${G}, h = ${H}; for (let i = 0; i < 3; i++) { const u = R.simTest.spawnUnit(g, 'f_rifle', h.owner, h.x + 512 + i * 256, h.y + 768); u.gov = h.id; } R.simTest.recount(g); })()`);
    await waitFor(`${H}.gov.as > 0 && ${UI}.hud.slots[1].confirm === true`, 4000, 'Upkeep asks for a second press while the base has an army');
    await key('u');
    await sleep(400);
    if (await js(`${H}.gov.lv !== 3`)) throw new Error('one U press left Full with an army');
    if (!(await js(`/hands you its army/.test(document.body.textContent)`))) throw new Error('no confirmation line for leaving Full');
    await key('u');
    await waitFor(`${H}.gov && ${H}.gov.lv === 1`, 3000, 'U U lowers the base to Upkeep');
    await key('Escape');
    // the end screen's Autonomy line
    await js(`${S}.session.send({ t: 'surrender' })`);
    await waitFor(`!document.getElementById('result').hidden`, 5000, 'the result screen');
    await waitFor(`/Autonomy: 1 base, peak Full, \\d+ min/.test(document.getElementById('resStats').textContent)`, 2000, 'the Autonomy line on the end screen');
    await shot('full-end-screen');
  } finally {
    await chrome.send('Emulation.clearDeviceMetricsOverride');
    await js('window.__rift && !document.getElementById("result").hidden && document.getElementById("resHome").click()').catch(() => {});
    await js('window.__rift && window.__rift.S.ui && document.getElementById("menuQuit").click()').catch(() => {});
  }
});
/** Base Autonomy by touch (AUTOMATION.md 6.2, TOUCH.md 4.1): the card button and the hold card's Autonomy, 44 px */
async function autonomyTouchRun(width, height, name) {
  // also Defend (A3): a tap on Defend raises the base, its lines show the garrison, a tap on Upkeep lowers it
  await bootTouch(width, height, [1, 2, 3]);
  const G = 'window.__rift.S.session.game';
  try {
    const hid = await autoSetup();
    const H = `${G}.byId.get(${hid})`;
    await js(`(() => { ${U}.setSelection([${hid}]); ${U}.centerOn(${H}.x, ${H}.y); })()`);
    await sleep(300);
    const r11 = await rectOf('#card .cmd[data-i="11"]');
    if (!r11 || r11[2] < 44 || r11[3] < 44) throw new Error(`Autonomy button ${JSON.stringify(r11)} (44 px at least)`);
    await tapEl('#card .cmd[data-i="11"]');
    await waitFor(`${U}.sub === 'auto'`, 2000, 'a tap opens the sub-card');
    await sleep(200);
    for (const i of [0, 1, 5, 6, 14]) { const r = await rectOf(`#card .cmd[data-i="${i}"]`); if (!r || r[2] < 44 || r[3] < 44) throw new Error(`sub-card button ${i}: ${JSON.stringify(r)}`); }
    await tapEl('#card .cmd[data-i="1"]');
    await waitFor(`${H}.gov && ${H}.gov.lv === 1`, 3000, 'a tap on Upkeep');
    await sleep(300);
    await tapEl('#card .cmd[data-i="5"]');
    await waitFor(autoSent(`c.t === 'fund'`), 2000, 'a tap on Add funds');
    await waitFor(`!document.getElementById('resBases').hidden`, 3000, 'the top bar tag');
    await sleep(300);
    await tapEl('#card .cmd[data-i="6"]');
    await waitFor(autoSent(`c.t === 'auto' && c.take === 1`), 2000, 'a tap on Take spare workers');
    await sleep(500);
    await shot(`autonomy-touch-${name}`);
    const r2 = await rectOf('#card .cmd[data-i="2"]');
    if (!r2 || r2[2] < 44 || r2[3] < 44) throw new Error(`Defend button ${JSON.stringify(r2)}`);
    await tapEl('#card .cmd[data-i="2"]');
    await waitFor(`${H}.gov && ${H}.gov.lv === 2`, 3000, 'a tap on Defend');
    await sleep(1200);
    if (!(await js(`document.querySelector('#card .cmd[data-i="2"]').classList.contains('active')`))) throw new Error('Defend does not glow');
    // the activation line puts its cost first: on a phone's two-line strip the cost is never cut off (A3 review)
    const strip = await js(`(() => { const m = document.getElementById('stripMsg'), sp = m && m.querySelector('span'); if (!sp || m.hidden || !/Defend \\(about/.test(sp.textContent)) return null; const r = document.createRange(); r.setStart(sp.firstChild || sp, 0); r.setEnd(sp.firstChild || sp, Math.min((sp.textContent.indexOf('ore)') + 4), (sp.firstChild || sp).length || 0)); const rr = r.getBoundingClientRect(), box = sp.getBoundingClientRect(); return { text: sp.textContent, fits: rr.bottom <= box.bottom + 1 }; })()`);
    if (name !== 'ipad' && (!strip || !strip.fits)) throw new Error(`Defend line on the strip: ${JSON.stringify(strip)}`);
    await shot(`autonomy-defend-touch-${name}`);
    // Full (A4): two taps (the first arms it and says what it does), then Surplus by a tap; both 44 px
    for (const i of [3, 7]) { const r = await rectOf(`#card .cmd[data-i="${i}"]`); if (!r || r[2] < 44 || r[3] < 44) throw new Error(`sub-card button ${i}: ${JSON.stringify(r)}`); }
    await tapEl('#card .cmd[data-i="3"]');
    await sleep(300);
    if (await js(`${H}.gov.lv === 3`)) throw new Error('one tap set Full');
    await tapEl('#card .cmd[data-i="3"]');
    await waitFor(`${H}.gov && ${H}.gov.lv === 3`, 3000, 'two taps on Full');
    await sleep(300);
    await tapEl('#card .cmd[data-i="7"]');
    await waitFor(`${H}.gov.sp === 1`, 3000, 'a tap on Surplus sets Reinforce');
    await sleep(900);
    await shot(`full-touch-${name}`);
    // the Surplus in force is marked on the button (its face shows the next state; A4 review)
    if (!(await js(`(() => { const n = document.querySelector('#card .cmd[data-i="7"] .now'); return !!n && n.textContent === '➜'; })()`))) throw new Error('no Reinforce mark on the Surplus button');
    await tapEl('#card .cmd[data-i="1"]');
    if (await js(`!!${U}.hud.armed`)) { await sleep(300); await tapEl('#card .cmd[data-i="1"]'); } // with an army: two taps
    await waitFor(`${H}.gov && ${H}.gov.lv === 1`, 3000, 'a tap on Upkeep lowers it');
    await sleep(300);
    if (name === 'ipad') {
      // the compact panel shows the whole card of a governed hub with a queue of 5
      await js(`(() => { for (let i = 0; i < 5; i++) window.__rift.S.session.send({ t: 'train', ids: [${hid}], type: 'f_worker' }); })()`);
      await waitFor(`${H}.queue.length >= 5`, 3000, 'five queued');
      await sleep(1200);
      await panelFits('iPad compact');
      await shot('autonomy-touch-ipad-queue');
    }
    await tapEl('#card .cmd[data-i="14"]');
    await waitFor(`!${U}.sub`, 1000, 'Back');
    // the hold card on the hub: Autonomy opens the same sub-card
    await js(`(() => { ${U}.setSelection([]); window.__rift.S.session.paused = true; })()`);
    await sleep(200);
    const hs = await js(`(() => { const h = ${H}; return ${U}.toScreen(h.x, h.y); })()`);
    await hold(hs[0], hs[1], 600);
    await touch('touchEnd', []);
    await sleep(250);
    const ab = await rectOf('#inspect [data-a="autonomy"]');
    if (!ab || ab[3] < 44) throw new Error(`hold card Autonomy ${JSON.stringify(ab)}`);
    if (ab[1] + ab[3] / 2 > (await js('window.innerHeight'))) throw new Error(`hold card Autonomy below the screen ${JSON.stringify(ab)}`);
    if (!(await js(`/Autonomy: Upkeep/.test(document.getElementById('inspect').textContent)`))) throw new Error('the hold card has no Autonomy lines');
    await tapEl('#inspect [data-a="autonomy"]');
    await waitFor(`${U}.sub === 'auto' && ${U}.sel.length === 1 && ${U}.sel[0] === ${hid}`, 2000, 'the hold card opens the sub-card').catch(async (e) => {
      throw new Error(`${e.message}: ${await js(`JSON.stringify({ sub: ${U}.sub, sel: ${U}.sel, inspect: document.getElementById('inspect').hidden, ab: ${JSON.stringify(ab)} })`)}`);
    });
    await js('window.__rift.S.session.paused = false');
    await sleep(200);
    await tapEl('#card .cmd[data-i="0"]');
    await waitFor(`!${H}.gov`, 3000, 'a tap on Off');
  } finally {
    await js('window.__rift.S.session.paused = false').catch(() => {});
    await endTouch();
  }
}
await step('touch: Autonomy on a phone (AUTOMATION.md 6.2): the card button, Upkeep, Add funds, Take spare workers, Defend, Full by two taps and Surplus by a tap (A4), back to Upkeep, Back, the hold card Autonomy, Off (phone landscape)', () => autonomyTouchRun(844, 390, 'phone'));
await step('touch: Autonomy on a phone held upright (AUTOMATION.md 6.2): the same steps (phone portrait)', () => autonomyTouchRun(390, 844, 'phone-portrait'));
await step('touch: Autonomy on an iPad (AUTOMATION.md 6.2): the same steps (iPad landscape)', () => autonomyTouchRun(1180, 820, 'ipad'));
await step('touch: the hold card of a Lumen base on Full fits a phone held sideways (TOUCH.md 4.3, A4 review): the body scrolls, the Autonomy button stays on screen', async () => {
  await bootTouch(844, 390, [1, 2, 3], 'duel', 'deep', 'lumen');
  const G = 'window.__rift.S.session.game';
  try {
    const hid = await js(`${G}.ents.find(e => !e.dead && e.owner === window.__rift.S.session.seat && e.t === 'l_hub').id`);
    const H = `${G}.byId.get(${hid})`;
    await js(`(() => { const s = window.__rift.S.session; s.send({ t: 'auto', ids: [${hid}], lv: 3 }); s.send({ t: 'auto', ids: [${hid}], surplus: 2 }); s.send({ t: 'fund', ids: [${hid}], ore: 900, flux: 500 }); })()`);
    await waitFor(`${H}.gov && ${H}.gov.lv === 3 && ${H}.gov.sp === 2`, 3000, 'Full with Attack waves');
    await sleep(1500);
    await js(`(() => { ${U}.setSelection([]); ${U}.centerOn(${H}.x, ${H}.y); window.__rift.S.session.paused = true; })()`);
    await sleep(300);
    const hs = await js(`(() => { const h = ${H}; return ${U}.toScreen(h.x, h.y); })()`);
    await hold(hs[0], hs[1], 600);
    await touch('touchEnd', []);
    await sleep(300);
    if (!(await js(`/Autonomy: Full/.test(document.getElementById('inspect').textContent)`))) throw new Error('the hold card has no Full lines');
    const ab = await rectOf('#inspect [data-a="autonomy"]');
    const box = await js(`(() => { const r = document.getElementById('inspect').getBoundingClientRect(); return [r.top, r.bottom, window.innerHeight]; })()`);
    if (!ab || ab[3] < 44 || ab[1] + ab[3] / 2 > box[2] - 2 || box[1] > box[2]) throw new Error(`hold card Autonomy off the screen ${JSON.stringify({ ab, box })}`);
    await shot('holdcard-lumen-full-phone');
    await tapEl('#inspect [data-a="autonomy"]');
    await waitFor(`${U}.sub === 'auto'`, 2000, 'the hold card opens the sub-card');
  } finally {
    await js('window.__rift.S.session.paused = false').catch(() => {});
    await endTouch();
  }
});
await step('autonomy lobby setting (AUTOMATION.md 7.3): Full without "(later update)" (A4), the host sets Limited, the room list tags it, the started game allows Defend and locks Full; a Full room allows Full and Surplus through the server', async () => {
  await reopen('#debug');
  await click('#btnOnline');
  await waitFor('document.getElementById("netState").className === "ok"', 8000, 'connected');
  await click('#btnCreate');
  await waitFor('!document.getElementById("lobby").hidden', 5000, 'lobby');
  if (await js('document.getElementById("lobbyAutoRow").hidden || document.getElementById("lobbyAuto").disabled')) throw new Error('lobby Autonomy control not usable by the host');
  const opts = await js(`[...document.querySelectorAll('#lobbyAuto option')].map(o => o.textContent).join('|')`);
  if (opts !== 'Off|Basic|Limited|Full') throw new Error(`options ${opts}`);
  await js(`(() => { const s = document.getElementById('lobbyAuto'); s.value = 'limited'; s.dispatchEvent(new Event('change')); })()`);
  await waitFor(`window.__rift.S.room && window.__rift.S.room.auto === 'limited'`, 5000, 'room Autonomy limited');
  await js(`(() => { const s = document.querySelector('#lobbySeats .prow:nth-child(2) select[data-k=kind]'); s.value = 'ai:normal'; s.dispatchEvent(new Event('change')); })()`);
  await waitFor(`document.querySelectorAll('#lobbySeats .prow select[data-k=faction]').length >= 2`, 5000, 'AI seat');
  await shot('lobby-autonomy-limited');
  await click('#btnStart');
  await waitFor('window.__rift.S.session && window.__rift.S.session.online && window.__rift.S.session.game.tick > 20', 10000, 'online ticks');
  const S = 'window.__rift.S', G = `${S}.session.game`, UI = `${S}.ui`;
  if (await js(`${G}.auto`) !== 'limited') throw new Error('game Autonomy not limited');
  const hid = await js(`${G}.ents.find(e => !e.dead && e.owner === ${S}.session.seat && window.__rift.TYPES[e.t].tags.includes('hub')).id`);
  await js(`(() => { ${UI}.setSelection([${hid}]); ${UI}.sub = 'auto'; ${UI}.hud.refreshCard(true); })()`);
  await sleep(300);
  if (await js(`document.querySelector('#card .cmd[data-i="2"]').classList.contains('locked')`)) throw new Error('Defend locked under Limited');
  if (!(await js(`document.querySelector('#card .cmd[data-i="3"]').classList.contains('locked') && ${UI}.hud.slots[3].why === 'Full is not allowed in this game' && !${UI}.hud.slots[7]`))) throw new Error('Full not locked (or Surplus shown) under Limited');
  await key('d');
  await waitFor(`${G}.byId.get(${hid}).gov && ${G}.byId.get(${hid}).gov.lv === 2`, 5000, 'D: Defend through the server');
  const room = await js('window.__rift.S.room.id');
  await js('document.getElementById("menuBtn").click(); document.getElementById("menuQuit").click()');
  await waitFor(`!document.getElementById('online').hidden`, 3000, 'back to the online screen');
  await js(`document.getElementById('btnRefresh').click()`);
  await waitFor(`(() => { const b = document.querySelector('#roomList button[data-room="${room}"]'); const row = b && b.closest('.roomrow'); return !!row && [...row.querySelectorAll('.tag')].some(t => t.textContent === 'Autonomy: Limited'); })()`, 5000, 'the Autonomy tag in the public games list');
  // a Full room (A4): F F sets Full and E sets Reinforce, both relayed by the server
  await click('#btnCreate');
  await waitFor('!document.getElementById("lobby").hidden', 5000, 'lobby');
  await js(`(() => { const s = document.getElementById('lobbyAuto'); s.value = 'full'; s.dispatchEvent(new Event('change')); })()`);
  await waitFor(`window.__rift.S.room && window.__rift.S.room.auto === 'full'`, 5000, 'room Autonomy full');
  await js(`(() => { const s = document.querySelector('#lobbySeats .prow:nth-child(2) select[data-k=kind]'); s.value = 'ai:normal'; s.dispatchEvent(new Event('change')); })()`);
  await waitFor(`document.querySelectorAll('#lobbySeats .prow select[data-k=faction]').length >= 2`, 5000, 'AI seat');
  await click('#btnStart');
  await waitFor('window.__rift.S.session && window.__rift.S.session.online && window.__rift.S.session.game.tick > 20', 10000, 'online ticks');
  if (await js(`${G}.auto`) !== 'full') throw new Error('game Autonomy not full');
  const hf = await js(`${G}.ents.find(e => !e.dead && e.owner === ${S}.session.seat && window.__rift.TYPES[e.t].tags.includes('hub')).id`);
  await js(`(() => { ${UI}.setSelection([${hf}]); ${UI}.sub = 'auto'; ${UI}.hud.refreshCard(true); })()`);
  await sleep(300);
  await key('f');
  await sleep(200);
  await key('f');
  await waitFor(`${G}.byId.get(${hf}).gov && ${G}.byId.get(${hf}).gov.lv === 3`, 5000, 'F F: Full through the server');
  await sleep(300);
  await key('e');
  await waitFor(`${G}.byId.get(${hf}).gov.sp === 1`, 5000, 'E: Reinforce through the server');
  await shot('lobby-autonomy-full');
  await js('document.getElementById("menuBtn").click(); document.getElementById("menuQuit").click()');
  await waitFor(`!document.getElementById('online').hidden`, 3000, 'back to the online screen');
  await reopen('#debug');
});
await step('touch: the Deep Tier build pages and research on a phone (TOUCH.md 4.2): Build, Advanced, the Crane Hall placed with ✓, Back and Clear step back one page, research by hold and tap', async () => {
  for (const [w, h] of [[844, 390], [390, 844]]) {
    await bootTouch(w, h, [1, 2, 3], 'duel', 'deep');
    try {
      if (await js('window.__rift.S.session.game.tech') !== 'deep') throw new Error('not Deep Tier');
      await js(`${U}.setSelection([${workersJS}[0].id])`);
      await sleep(200);
      await tapEl('#card .cmd[data-i="10"]');
      await waitFor(`${U}.sub === 'build'`, 2000, 'build menu');
      // at most 9 visible buttons, every one at least 44 px
      const sizes = await js(`[...document.querySelectorAll('#card .cmd')].map((b) => b.getBoundingClientRect()).filter((r) => r.width > 0).map((r) => [Math.round(r.width), Math.round(r.height)])`);
      if (sizes.length > 9 || sizes.some(([bw, bh]) => bw < 44 || bh < 44)) throw new Error(`${w}x${h} first page ${JSON.stringify(sizes)}`);
      await tapEl('#card .cmd[data-i="6"]');
      await waitFor(`${U}.sub === 'adv'`, 2000, 'Advanced page');
      await shot(`touch-advanced-${w}x${h}`);
      // Clear on the rail reads Back and goes back one page, then out
      await tapEl('#clearBtn');
      await waitFor(`${U}.sub === 'build'`, 2000, 'Clear: back to the first page');
      await tapEl('#card .cmd[data-i="6"]');
      await waitFor(`${U}.sub === 'adv'`, 2000, 'Advanced page again');
      // the Crane Hall's button needs a Foundry and an Armory: give them, then pick it and confirm with ✓
      await js(`(() => { const R = window.__rift, s = R.S.session, g = s.game, me = s.seat; const hub = g.ents.find((e) => e.owner === me && R.TYPES[e.t].tags.includes('hub'));
        R.simTest.spawnBuilding(g, 'f_foundry', me, hub.tx - 8, hub.ty - 6, true); R.simTest.spawnBuilding(g, 'f_armory', me, hub.tx - 8, hub.ty - 2, true); R.simTest.recount(g); })()`);
      await sleep(300);
      const slot = await js(`${U}.hud.slots.findIndex((x) => x && x.type === 'f_crane')`);
      if (slot < 0) throw new Error('no Crane Hall on the Advanced page');
      await tapEl(`#card .cmd[data-i="${slot}"]`);
      await waitFor(`${U}.mode && ${U}.mode.k === 'build' && ${U}.mode.type === 'f_crane'`, 2000, 'Crane Hall placement');
      await tapEl('#card .cmd[data-i="14"]');
      await waitFor(`!${U}.mode`, 2000, '✕ cancels the placement');
      // again, on a free spot, and ✓ builds it
      await js(`${U}.setSelection([${workersJS}[0].id]); ${U}.sub = 'adv'; ${U}.hud.refreshCard(true)`);
      await sleep(250);
      await tapEl(`#card .cmd[data-i="${slot}"]`);
      await waitFor(`${U}.place && ${U}.place.type === 'f_crane'`, 2000, 'Crane Hall placement again');
      const spot = await js(`(() => { const ui = ${U}, h = ${hubJS}; for (let r = 5; r < 14; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const tx = h.tx + dx, ty = h.ty + dy; if (ui.ghostAtTile('f_crane', tx, ty).ok) { ui.startPlace('f_crane', [tx, ty]); ui.centerOn((tx + 1.5) * 256, (ty + 1.5) * 256); return [tx, ty]; } } return null; })()`);
      if (!spot) throw new Error('no free spot for the Crane Hall');
      await sleep(250);
      await tapEl('#placeOk');
      await waitFor(`window.__sent.some((c) => c.t === 'build' && c.type === 'f_crane')`, 2000, '✓ builds the Crane Hall');
      // research by touch: a hold shows the exact effect (or the lock's reason), a tap researches (TOUCH.md 4.2)
      await js(`(() => { const R = window.__rift, s = R.S.session, g = s.game, me = s.seat, p = g.players[me]; p.up.w = 2; p.up.a = 2; p.ore = 5000; p.flux = 5000;
        const lab = g.ents.find((e) => e.owner === me && e.t === 'f_armory'); ${U}.setSelection([lab.id]); window.__sent.length = 0; })()`);
      await sleep(300);
      const rs = await js(`${U}.hud.slots.slice(0, 4).map((x) => x && x.name)`);
      if (rs[0] !== 'Research Weapons III' || rs[2] !== 'Research Long Barrels' || rs[3] !== 'Research Afterburners') throw new Error(`research card ${rs}`);
      const sz = await rectOf('#card .cmd[data-i="2"]');
      if (sz[2] < 44 || sz[3] < 44) throw new Error(`research button ${sz[2]}x${sz[3]}`);
      const holdTip = async (i) => {
        const r = await rectOf(`#card .cmd[data-i="${i}"]`);
        await touch('touchStart', [[r[0], r[1]]]);
        await sleep(650);
        const text = await js(`document.getElementById('tip').hidden ? '' : document.getElementById('tip').textContent`);
        await touch('touchEnd', []);
        await sleep(250);
        await tap(Math.round(w / 2), Math.round(h * 0.3)); // closes the tooltip and is consumed
        await sleep(150);
        return text;
      };
      const t3 = await holdTip(3);
      if (!/Hawks fly at 4\.5 tiles per second/.test(t3) || !/Requires Airstrip/.test(t3)) throw new Error(`Afterburners hold: ${t3}`);
      const t0 = await holdTip(0);
      if (!/Requires Crane Hall/.test(t0)) throw new Error(`Weapons III hold: ${t0}`);
      if (await js(`window.__sent.some((c) => c.t === 'research')`)) throw new Error('a hold researched');
      await tapEl('#card .cmd[data-i="2"]');
      await waitFor(`window.__sent.some((c) => c.t === 'research' && c.up === 'f_barrels')`, 2000, 'a tap researches Long Barrels');
      if (w > h) await shot('touch-research-844x390');
    } finally {
      await endTouch();
    }
  }
});
await step('touch: rail, mode bar, Queue, Clear, the two-tap guard, the card hold, Surrender confirm (phone landscape)', async () => {
  await bootTouch(844, 390);
  try {
    const rail = await js(`[...document.querySelectorAll('#rail .rb')].map(b => { const r = b.getBoundingClientRect(); return [b.id, Math.round(r.width), Math.round(r.height)]; }).filter(([, w]) => w > 0)`);
    if (rail.length !== 7 || rail.some(([, w, h]) => w < 44 || h < 44)) throw new Error(`rail ${JSON.stringify(rail)}`);
    if (!(await js(`document.getElementById('chatBtn').hidden`))) throw new Error('a chat button offline');
    await js(`${U}.setSelection(${workersJS}.map(e => e.id))`);
    await sleep(200);
    // costs on the button faces (4.2): the build menu shows the Habitat's ore cost
    await tapEl('#card .cmd[data-i="10"]');
    await waitFor(`document.querySelector('#card .cmd[data-i="1"] .cost')`, 2000, 'cost label on the Habitat button');
    await tapEl('#clearBtn');
    await waitFor(`!${U}.sub`, 2000, 'Clear goes back from the build menu');
    // Attack, then Attack again: disarmed (a desktop A, A re-arms; a finger toggles, 3.3)
    await tapEl('#card .cmd[data-i="3"]');
    await waitFor(`${U}.mode && ${U}.mode.k === 'attack'`, 2000, 'Attack armed');
    await sleep(150);
    if (!/^Attack/.test(await modeBarText())) throw new Error(`mode bar reads "${await modeBarText()}"`);
    await tapEl('#card .cmd[data-i="3"]');
    await waitFor(`!${U}.mode`, 2000, 'a second tap on Attack disarms it');
    await tapEl('#card .cmd[data-i="3"]');
    await waitFor(`${U}.mode && ${U}.mode.k === 'attack'`, 2000, 'Attack armed again');
    await sleep(150);
    await tapEl('#modeX');
    await waitFor(`!${U}.mode && document.getElementById('modeBar').hidden`, 2000, '✕ on the mode bar disarms');
    // Queue: the mode bar says so; it goes off by itself after a while without input (10 s; shortened here)
    await js(`${U}.queueIdleMs = 1500`);
    await tapEl('#queueBtn');
    await waitFor(`${U}.queue`, 1000, 'Queue on');
    await sleep(200);
    if (!/^Queue on/.test(await modeBarText())) throw new Error(`mode bar with Queue reads "${await modeBarText()}"`);
    await waitFor(`!${U}.queue`, 5000, 'Queue off after the idle time');
    await js(`${U}.queueIdleMs = 10000`);
    // with Queue on, a tap on a filled chip adds the selection to the group
    await js(`${U}.setSelection(${workersJS}.slice(0, 2).map(e => e.id))`);
    await sleep(200);
    await tapEl('#grp1');
    await waitFor(`${U}.group(1).length === 2`, 2000, 'group 1 saved');
    await js(`${U}.setSelection(${workersJS}.slice(2, 4).map(e => e.id))`);
    await tapEl('#queueBtn');
    await tapEl('#grp1');
    await waitFor(`${U}.group(1).length === 4`, 2000, 'Queue + chip adds to group 1');
    if ((await js(`${U}.sel.length`)) !== 2) throw new Error('the chip with Queue changed the selection');
    await tapEl('#clearBtn'); // Queue off
    if (await js(`${U}.queue`)) throw new Error('Clear did not switch Queue off');
    // an unfinished structure: Clear deselects it and never cancels it; Cancel construction takes two taps
    await js(`(() => { const S = window.__rift.S, ws = ${workersJS}, w = ws[ws.length - 1], h = ${hubJS};
      S.session.send({ t: 'stop', ids: ws.map(e => e.id) });
      S.session.send({ t: 'build', ids: [w.id], type: 'f_supply', tx: h.tx + 6, ty: h.ty + 5 }); S.session.speed = 4; })()`);
    await waitFor(`window.__rift.S.session.game.ents.some(e => !e.dead && e.t === 'f_supply' && !e.done)`, 15000, 'a Habitat site');
    await js(`window.__rift.S.session.speed = 1`);
    const site = await js(`window.__rift.S.session.game.ents.find(e => !e.dead && e.t === 'f_supply' && !e.done).id`);
    await js(`${U}.setSelection([${site}])`);
    await sleep(200);
    await tapEl('#clearBtn');
    await waitFor(`${U}.sel.length === 0`, 2000, 'Clear deselects the site');
    if (!(await js(`!!window.__rift.S.session.game.byId.get(${site}) && !window.__rift.S.session.game.byId.get(${site}).dead`))) throw new Error('Clear cancelled the construction');
    await js(`${U}.setSelection([${site}])`);
    await sleep(200);
    await tapEl('#card .cmd[data-i="14"]');
    await sleep(300);
    if (!(await js(`document.querySelector('#card .cmd[data-i="14"]').classList.contains('confirm')`))) throw new Error('the first tap on Cancel construction did not ask again');
    if (await js(`window.__sent.some(c => c.t === 'cancel')`)) throw new Error('one tap cancelled the construction');
    await tapEl('#card .cmd[data-i="14"]');
    await waitFor(`window.__sent.some(c => c.t === 'cancel' && c.id === ${site})`, 2000, 'the second tap cancels');
    // card hold: the tooltip, never a press, even when the card rebuilds under the finger (ore changes)
    await js(`(() => { const h = ${hubJS}; ${U}.setSelection([h.id]); window.__sent.length = 0; })()`);
    await sleep(300);
    const eb = await rectOf('#card .cmd[data-i="0"]');
    await touch('touchStart', [[eb[0], eb[1]]]);
    await sleep(250);
    await js(`window.__rift.S.session.game.players[window.__rift.S.session.seat].ore -= 7`);
    await sleep(400);
    const tipUp = await js(`!document.getElementById('tip').hidden`);
    await touch('touchEnd', []);
    await sleep(250);
    if (!tipUp) throw new Error('no tooltip after a 650 ms hold');
    if (await js(`window.__sent.some(c => c.t === 'train')`)) throw new Error('the hold trained a unit');
    if (await js(`document.getElementById('tip').hidden`)) throw new Error('the tooltip went at once after the release');
    await tap(420, 120); // closes the tooltip and is consumed
    if (!(await js(`document.getElementById('tip').hidden`))) throw new Error('a tap did not close the tooltip');
    if ((await js(`${U}.sel.length`)) !== 1) throw new Error('the tap that closed the tooltip did something');
    await tapEl('#card .cmd[data-i="0"]');
    await waitFor(`window.__sent.filter(c => c.t === 'train').length === 1`, 2000, 'a tap trains one');
    await tapEl('#queueBtn');
    await tapEl('#card .cmd[data-i="0"]');
    await waitFor(`window.__sent.filter(c => c.t === 'train').length === 6`, 2000, 'with Queue on, a tap queues five');
    await tapEl('#clearBtn');
    // rail: Idle selects an idle worker and centres on it
    await js(`(() => { window.__rift.S.session.send({ t: 'stop', ids: ${workersJS}.map(e => e.id) }); ${U}.setSelection([]); })()`);
    await sleep(300);
    await tapEl('#idleBtn');
    await waitFor(`${U}.sel.length === 1`, 2000, 'Idle selects one worker');
    // centred on it, or as near as the map's edge lets the camera go: in the clear map rect
    const idle = await js(`(() => { const ui = ${U}, e = ui.selected()[0], v = ui.viewRect(), [x, y] = ui.toScreen(e.x, e.y); return [x >= v.left && x <= v.right && y >= v.top && y <= v.bottom, e.orders.length, x, y, v]; })()`);
    if (!idle[0] || idle[1]) throw new Error(`Idle: ${JSON.stringify(idle)}`);
    // Alert centres on an attack (injected), and its dot lights
    const at = await js(`(() => { const g = window.__rift.S.session.game; const x = (g.map.w >> 1) * 256, y = (g.map.h >> 1) * 256;
      ${U}.handleEvents([{ k: 'attacked', owner: window.__rift.S.session.seat, x, y }], ${U}.animT); return [x, y]; })()`);
    await sleep(300);
    if (await js(`document.querySelector('#alertBtn .dot').hidden`)) throw new Error('no alert dot');
    await tapEl('#alertBtn');
    const ac = await js(`(() => { const ui = ${U}, v = ui.viewRect(), [x, y] = ui.toWorld(v.left + v.w / 2, v.top + v.h / 2); return [x, y]; })()`);
    if (Math.hypot(ac[0] - at[0], ac[1] - at[1]) > 2 * 256) throw new Error(`Alert centred at ${ac}, not ${at}`);
    // Army selects every non-worker
    await js(`(() => { const h = ${hubJS}; window.__rift.S.session.system({ t: 'spawn', seat: window.__rift.S.session.seat, type: 'f_rifle', n: 3, tx: (h.tx + 8), ty: (h.ty + 2) }); })()`);
    await waitFor(`window.__rift.S.session.game.ents.filter(e => !e.dead && e.t === 'f_rifle').length === 3`, 3000, 'three riflemen');
    await tapEl('#armyBtn');
    await waitFor(`${U}.sel.length === 3 && ${U}.selected().every(e => e.t === 'f_rifle')`, 2000, 'Army selects the riflemen');
    // Surrender asks first on touch
    await tapEl('#menuBtn');
    await waitFor(visible('menu'), 2000, 'menu');
    await shot('touch-menu');
    await tapEl('#menuSurrender');
    await waitFor(visible('surConfirm'), 2000, 'surrender confirmation');
    await tapEl('#surNo');
    await sleep(200);
    if (await js(`window.__rift.S.session.game.over`)) throw new Error('surrendered without confirming');
    await tapEl('#menuResume');
    await shot('touch-rail');
  } finally {
    await endTouch();
  }
});

await step('touch: salvage with two taps on the card and on the hold card, Stop in one, the wall-in ✓ refused once (iPad landscape, Ashen Crossing)', async () => {
  await bootTouch(1180, 820, [1, 2, 3], 'crossing');
  const G = 'window.__rift.S.session.game', me = `${G}.players[window.__rift.S.session.seat]`;
  const habs = `${G}.ents.filter(e => !e.dead && e.owner === window.__rift.S.session.seat && e.t === 'f_supply')`;
  try {
    // two Habitats, built at speed
    await js(`(() => { const ui = ${U}, ws = ${workersJS}, h = ${hubJS}; window.__rift.S.session.send({ t: 'stop', ids: ws.map(e => e.id) }); let n = 0;
      for (let r = 5; r < 14 && n < 2; r++) for (let dy = -r; dy <= r && n < 2; dy++) for (let dx = -r; dx <= r && n < 2; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || (dx + dy) % 3) continue; const tx = h.tx + dx, ty = h.ty + dy;
        if (ui.ghostAtTile('f_supply', tx, ty).ok && !ui.ghostWall('f_supply', tx, ty) && !ui.reserved('f_supply', tx, ty)) { window.__rift.S.session.send({ t: 'build', ids: [ws[n].id], type: 'f_supply', tx, ty }); ui.pendingSites.push({ tx: tx - 1, ty: ty - 1, w: 4, h: 4, t: performance.now() }); n++; } }
      window.__rift.S.session.speed = 8; })()`);
    await waitFor(`${habs}.length === 2 && ${habs}.every(b => b.done)`, 30000, 'two Habitats');
    await js(`window.__rift.S.session.speed = 1`);
    const hab = await js(`(() => { const b = ${habs}[0]; ${U}.setSelection([b.id]); ${U}.centerOn(b.x, b.y); window.__sent.length = 0; return b.id; })()`);
    await sleep(250);
    // the card: the first tap asks again (red, "Tap again"), the second dismantles; Stop is one tap
    const s13 = '#card .cmd[data-i="13"]';
    await tapEl(s13);
    await sleep(200);
    const armed = await js(`[document.querySelector('${s13}').classList.contains('confirm'), document.querySelector('${s13}').textContent]`);
    if (!armed[0] || !/Tap again/.test(armed[1])) throw new Error(`first tap: ${JSON.stringify(armed)}`);
    // the armed button stays a button (the overlay class .confirm once made it cover the whole screen)
    const ar = await rectOf(s13);
    if (!ar || ar[2] > 120 || ar[3] > 120) throw new Error(`the armed button is ${ar && ar[2]}x${ar && ar[3]}`);
    if (await js(`window.__sent.some(c => c.t === 'salvage')`)) throw new Error('one tap salvaged');
    if (!(await alertSays('/Supply cap 35 -> 25\\. Tap again to confirm\\./'))) throw new Error('the confirm message does not show the supply cap');
    await shot('touch-salvage-armed');
    await tapEl(s13);
    await waitFor(`${G}.byId.get(${hab}).salv > 0`, 2000, 'the second tap dismantles');
    await sleep(300);
    if (await alertSays('/Tap again to confirm/')) throw new Error('"Tap again to confirm" stayed over a running countdown');
    await tapEl(s13);
    await waitFor(`${G}.byId.get(${hab}).salv === 0`, 2000, 'Stop in one tap');
    // the hold card: Dismantle, two taps; the first says what you get and lose
    const hp = await js(`(() => { const b = ${G}.byId.get(${hab}); return ${U}.toScreen(b.x, b.y); })()`);
    // (a busy page can turn the first hold into a tap that selects: deselect and hold again, at most three times)
    for (let i = 0; i < 3 && !(await js(`!document.getElementById('inspect').hidden && !!document.querySelector('#inspect [data-a="salvage"]')`)); i++) {
      await js(`${U}.setSelection([])`);
      await sleep(300);
      await hold(hp[0], hp[1], 700 + 200 * i);
      await touch('touchEnd', []);
      await sleep(300);
    }
    const acts = await js(`[...document.querySelectorAll('#inspect [data-a]')].map(b => b.dataset.a + ':' + b.textContent).join()`);
    if (!/salvage:Dismantle/.test(acts)) throw new Error(`hold card buttons: ${acts} ${JSON.stringify(await js(`(() => { const ui = ${U}; return { h: ui.holdAsAt(${hp[0]}, ${hp[1]}, 'touch'), el: document.elementFromPoint(${hp[0]}, ${hp[1]}).id, sel: ui.sel, ov: ui.overlayOpen(), opts: ui.touchOpts, coach: !document.getElementById('coach').hidden, hp: ${JSON.stringify(hp)} }; })()`))}`);
    await tapEl('#inspect [data-a="salvage"]');
    await sleep(200);
    const hc = await js(`[document.querySelector('#inspect [data-a="salvage"]').className, document.querySelector('#inspect .isalv').hidden, document.querySelector('#inspect .isalv').textContent, document.getElementById('inspect').hidden]`);
    if (hc[0] !== 'arm' || hc[1] || !/Supply cap 35 -> 25/.test(hc[2]) || hc[3]) throw new Error(`hold card first tap: ${JSON.stringify(hc)}`);
    if (await js(`window.__sent.filter(c => c.t === 'salvage').length !== 2`)) throw new Error('the first hold-card tap salvaged');
    await shot('touch-salvage-holdcard');
    await tapEl('#inspect [data-a="salvage"]');
    await waitFor(`${G}.byId.get(${hab}).salv > 0`, 2000, 'the second hold-card tap dismantles');
    if (!(await js(`document.getElementById('inspect').hidden`))) throw new Error('the hold card stayed open');
    await waitFor(`!${G}.byId.get(${hab}) || ${G}.byId.get(${hab}).dead`, 9000, 'the Habitat is gone');
    // the wall-in spot by touch: the first ✓ is refused with the warning, the second builds
    await js(`(() => { ${me}.have.f_supply = 1; ${U}.setSelection(${workersJS}.map(e => e.id)); window.__sent.length = 0; })()`);
    await sleep(200);
    await tapEl('#card .cmd[data-i="10"]');
    await sleep(150);
    await tapEl('#card .cmd[data-i="3"]');
    await waitFor(`${U}.place && ${U}.place.type === 'f_barracks'`, 2000, 'Barracks placement');
    const spot = await js(`(() => { const ui = ${U}, h = ${hubJS}; for (let r = 4; r < 18; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = h.tx + dx, ty = h.ty + dy; if (ui.ghostAtTile('f_barracks', tx, ty).ok && ui.ghostWall('f_barracks', tx, ty)) { ui.startPlace('f_barracks', [tx, ty]); return [tx, ty]; } } return null; })()`);
    if (!spot) throw new Error('no wall-in spot');
    await sleep(250);
    await shot('touch-wallin-ghost');
    await tapEl('#placeOk');
    await sleep(300);
    if (await js(`window.__sent.some(c => c.t === 'build')`)) throw new Error('the first ✓ on a wall-in spot built');
    if (!(await alertSays('/This blocks your base exit\\. Tap ✓ again to build anyway\\./'))) throw new Error('no wall-in message on touch');
    await tapEl('#placeOk');
    await waitFor(`window.__sent.some(c => c.t === 'build' && c.type === 'f_barracks' && c.tx === ${spot[0]} && c.ty === ${spot[1]})`, 2000, 'the second ✓ builds anyway');
  } finally {
    await endTouch();
  }
});
await step('touch: coach mark, info card, hold card with Repair, touch placement with the ghost, ✓ and ✕ (iPad landscape)', async () => {
  await bootTouch(1180, 820, [2, 3]);
  try {
    // coach mark 1 shows after 10 s of battle (the clock is moved on here) and goes when the player boxes
    await js(`${U}.animT += 11000`);
    await waitFor(`!document.getElementById('coach').hidden && /Hold the ground/.test(document.getElementById('coachText').textContent)`, 3000, 'coach mark 1');
    const g0 = await js(`(() => { const ui = ${U}; const v = ui.viewRect(); for (let y = v.top + 80; y < v.bottom - 120; y += 23) for (let x = v.left + 80; x < v.right - 200; x += 31) if (ui.holdAsAt(x, y, 'touch').holdAs === 'box') { const el = document.elementFromPoint(x, y), el2 = document.elementFromPoint(x + 100, y + 60); if (el && el.id === 'game' && el2 && el2.id === 'game') return [x, y]; } return null; })()`);
    if (!g0) throw new Error('no free ground for a box');
    await hold(g0[0], g0[1], 560);
    await dragTo([g0, [g0[0] + 50, g0[1] + 30], [g0[0] + 100, g0[1] + 60]]);
    await waitFor(`document.getElementById('coach').hidden && JSON.parse(localStorage.getItem('rift.touch.v1')).coach.includes(1)`, 3000, 'coach mark 1 learnt by a box');
    // info card: riflemen far away are selected; hold an enemy near the hub: the card shows, no order
    const enemyWorker = await js(`(() => { const S = window.__rift.S, g = S.session.game, me = S.session.seat, en = g.players.find(p => p.seat !== me);
      const f = { forge: 'f', thorn: 't', lumen: 'l' }[en.faction] + '_worker', h = ${hubJS};
      S.session.system({ t: 'spawn', seat: en.seat, type: f, n: 1, tx: h.tx + 6, ty: h.ty + 1 });
      S.session.system({ t: 'spawn', seat: me, type: 'f_rifle', n: 2, tx: Math.min(g.map.w - 3, h.tx + 22), ty: Math.min(g.map.h - 3, h.ty + 18) });
      S.session.paused = true; S.session.tick(); // spawned now; paused, so the enemy worker stays put
      return f; })()`);
    await waitFor(`window.__rift.S.session.game.ents.some(e => !e.dead && e.t === '${enemyWorker}' && e.owner !== window.__rift.S.session.seat) && window.__rift.S.session.game.ents.filter(e => !e.dead && e.t === 'f_rifle').length === 2`, 3000, 'spawned');
    // the game is paused for the hold (the enemy worker walks home otherwise); orders show in what the UI sends
    const ep = await js(`(() => { const S = window.__rift.S, ui = S.ui, g = S.session.game; const en = g.ents.filter(e => !e.dead && e.t === '${enemyWorker}' && e.owner !== S.session.seat).pop(); // the spawned one
      S.session.paused = true; ui.setSelection(g.ents.filter(e => !e.dead && e.t === 'f_rifle').map(e => e.id)); ui.centerOn(en.x, en.y); ui.vision.update(g); window.__sent.length = 0; return ui.toScreen(en.x, en.y); })()`);
    await sleep(200);
    await touch('touchStart', [ep]);
    await sleep(500);
    const card = await js(`[!document.getElementById('inspect').hidden, document.getElementById('inspect').dataset.kind, window.__sent.length]`);
    await shot('touch-inspect');
    await touch('touchEnd', []);
    await sleep(150);
    if (!card[0] || card[1] !== 'info') throw new Error(`info card ${JSON.stringify(card)}`);
    if (card[2]) throw new Error(`holding the enemy gave orders: ${card[2]}`);
    if (await js(`document.getElementById('inspect').hidden`)) throw new Error('the info card went at once after the release');
    await tap(g0[0], g0[1]); // within its 1.5 s: closes the card and is consumed, no move order for the riflemen
    await sleep(300);
    if (!(await js(`document.getElementById('inspect').hidden`))) throw new Error('a tap did not close the info card');
    if (await js(`window.__sent.length`)) throw new Error('the tap that closed the card ordered the riflemen');
    if ((await js(`${U}.sel.length`)) !== 2) throw new Error('the tap that closed the card changed the selection');
    await js(`window.__rift.S.session.paused = false`);
    // hold card: Engineers selected, hold the damaged Command Yard and lift: Repair; a tap on it repairs
    const hp = await js(`(() => { const ui = ${U}, h = ${hubJS}; h.hp = window.__rift.TYPES[h.t].hp - 400; ui.setSelection(${workersJS}.map(e => e.id)); ui.centerOn(h.x, h.y); return ui.toScreen(h.x, h.y); })()`);
    await sleep(250);
    await hold(hp[0], hp[1], 600);
    await touch('touchEnd', []);
    await sleep(250);
    const hc = await js(`[!document.getElementById('inspect').hidden, document.getElementById('inspect').dataset.kind, [...document.querySelectorAll('#inspect [data-a]')].map(b => b.dataset.a).join(), document.querySelector('#inspect .itap') && document.querySelector('#inspect .itap').textContent]`);
    if (!hc[0] || hc[1] !== 'hold' || !/repair/.test(hc[2])) throw new Error(`hold card ${JSON.stringify(hc)}`);
    await shot('touch-holdcard');
    await tapEl('#inspect [data-a="repair"]');
    await waitFor(`window.__sent.some(c => c.t === 'repair')`, 2000, 'Repair from the hold card');
    // (a two-finger tap on an open hold card is checked in the phone landscape gesture step, the last touch step: after an
    // emulated two-finger touch, the touches of the next pages reach the page as clicks only, with no pointer events)
    // a plain tap on the structure selects it
    await js(`${U}.setSelection(${workersJS}.map(e => e.id))`);
    await sleep(200);
    await tap(hp[0], hp[1]);
    await waitFor(`${U}.sel.length === 1 && ${U}.sel[0] === ${hubJS}.id`, 2000, 'a tap on the Command Yard selects it');
    // placement: Build, Habitat: the ghost appears in view, the card shows only ✓ and ✕
    await js(`(() => { window.__rift.S.session.send({ t: 'stop', ids: ${workersJS}.map(e => e.id) }); ${U}.setSelection(${workersJS}.map(e => e.id)); window.__sent.length = 0; })()`);
    await sleep(250);
    await tapEl('#card .cmd[data-i="10"]');
    await sleep(150);
    await tapEl('#card .cmd[data-i="1"]');
    await waitFor(`${U}.place && ${U}.place.type === 'f_supply'`, 2000, 'touch placement');
    await sleep(200);
    const pl = await js(`(() => { const ui = ${U}, r = ui.ghostRect(), v = ui.viewRect(), b = document.getElementById('placeBar').getBoundingClientRect();
      return { inView: r.left >= v.left && r.right <= v.right && r.top >= v.top && r.bottom <= v.bottom, slots: [...document.querySelectorAll('#card .cmd:not(.empty)')].map(b => b.dataset.i).join(),
        bar: !document.getElementById('placeBar').hidden && b.left >= v.left - 1 && b.right <= v.right + 1 && b.top >= v.top - 1 && b.bottom <= v.bottom + 1, ok: ui.place.ok, w: Math.round(b.width), h: Math.round(b.height) }; })()`);
    if (!pl.inView || pl.slots !== '13,14' || !pl.bar || !pl.ok) throw new Error(`placement ${JSON.stringify(pl)}`);
    const okR = await rectOf('#placeOk');
    if (okR[2] < 52 || okR[3] < 44) throw new Error(`✓ is ${okR[2]}x${okR[3]}`);
    await shot('touch-place');
    // a pan elsewhere moves the camera, never builds; a hold elsewhere never boxes (the builders stay selected)
    const t0 = await js(`[${U}.place.tx, ${U}.place.ty, ${U}.cam.x, ${U}.cam.y, ${U}.sel.length]`);
    const far = await js(`(() => { const ui = ${U}, v = ui.viewRect(); for (let y = v.top + 60; y < v.bottom - 60; y += 20) for (let x = v.left + 160; x < v.right - 60; x += 20) if (!ui.onGhost(x, y, 40) && !ui.onGhost(x - 100, y, 40) && (document.elementFromPoint(x, y) || {}).id === 'game' && (document.elementFromPoint(x - 100, y) || {}).id === 'game') return [x, y]; return null; })()`);
    await touch('touchStart', [far]);
    await dragTo([far, [far[0] - 50, far[1]], [far[0] - 100, far[1]]]);
    const t1 = await js(`[${U}.place.tx, ${U}.place.ty, ${U}.cam.x, ${U}.cam.y, ${U}.sel.length]`);
    if (t1[0] !== t0[0] || t1[1] !== t0[1] || Math.abs(t1[2] - t0[2]) < 1) throw new Error(`pan during placement ${t0} -> ${t1}`);
    if (await js(`window.__sent.some(c => c.t === 'build')`)) throw new Error('a pan built');
    await hold(far[0] - 100, far[1], 600);
    await touch('touchEnd', []);
    await sleep(200);
    if ((await js(`${U}.sel.length`)) !== t0[4] || (await js(`window.__sent.some(c => c.t === 'build')`))) throw new Error('a hold during placement boxed or built');
    // drag the ghost by three tiles, then ✓: the build order goes to the new tiles
    const spot = await js(`(() => { const ui = ${U}, h = ${hubJS}; for (let r = 6; r < 16; r++) for (let dy = 2; dy <= r; dy++) for (let dx = 2; dx <= r; dx++) {
      const tx = h.tx + dx, ty = h.ty + dy; if (ui.ghostAtTile('f_supply', tx, ty).ok && ui.ghostAtTile('f_supply', tx + 3, ty).ok) { ui.startPlace('f_supply', [tx, ty]); ui.centerOn((tx + 2) * 256, (ty + 1) * 256); return [tx, ty]; } } return null; })()`);
    if (!spot) throw new Error('no free spot for the ghost drag');
    await sleep(200);
    const gr = await js(`(() => { const ui = ${U}, r = ui.ghostRect(); return [(r.left + r.right) / 2, (r.top + r.bottom) / 2, ui.cam.zoom, ui.place.tx, ui.place.ty, ui.place.ok]; })()`);
    if (!gr[5]) throw new Error('the test spot for the ghost is not valid');
    await touch('touchStart', [[gr[0], gr[1]]]);
    await dragTo([[gr[0], gr[1]], [gr[0] + gr[2], gr[1]], [gr[0] + 2 * gr[2], gr[1]], [gr[0] + 3 * gr[2], gr[1]]]);
    const moved = await js(`[${U}.place.tx, ${U}.place.ty, ${U}.place.ok]`);
    if (moved[0] !== gr[3] + 3 || moved[1] !== gr[4]) throw new Error(`ghost drag: ${gr.slice(3, 5)} -> ${moved}`);
    if (!moved[2]) throw new Error('the dragged-to spot is not valid');
    // a double tap on ✓: the second tap lands where ✓ was, on the map, and must not replace the build order
    const okP = await rectOf('#placeOk');
    const nOk = await js(`window.__sent.length`);
    await tap(okP[0], okP[1]);
    await tap(okP[0] + 2, okP[1] + 1);
    await sleep(300);
    const afterOk = await js(`window.__sent.slice(${nOk}).map(c => c.t)`);
    if (afterOk.join() !== 'build') throw new Error(`a double tap on ✓ sent ${afterOk}`);
    await waitFor(`window.__sent.some(c => c.t === 'build' && c.type === 'f_supply' && c.tx === ${moved[0]} && c.ty === ${moved[1]})`, 2000, 'build order at the dragged spot');
    if (await js(`!!${U}.place`)) throw new Error('the placement did not end after ✓');
    // ✓ on an invalid spot: nothing is built, and a warning says why; ✕ ends the placement
    await tapEl('#card .cmd[data-i="10"]');
    await sleep(150);
    await tapEl('#card .cmd[data-i="1"]');
    await waitFor(`${U}.place`, 2000, 'placement again');
    await js(`window.__sent.length = 0`);
    const hs = await js(`(() => { const ui = ${U}, h = ${hubJS}; ui.centerOn(h.x, h.y); return ui.toScreen(h.x, h.y); })()`);
    await sleep(150);
    await tap(hs[0], hs[1]); // the ghost moves onto the Command Yard
    await waitFor(`${U}.place && !${U}.place.ok`, 2000, 'the ghost on the Command Yard is invalid');
    await tapEl('#placeOk');
    await sleep(300);
    if (await js(`window.__sent.some(c => c.t === 'build')`)) throw new Error('✓ on an invalid spot built');
    if (!(await js(`[...document.querySelectorAll('#alerts .alert')].some(a => /Cannot build there/.test(a.textContent))`))) throw new Error('no warning for the invalid spot');
    await tapEl('#placeCancel');
    await waitFor(`!${U}.place && !${U}.mode`, 2000, '✕ ends the placement');
  } finally {
    await endTouch();
  }
});
// ---------------------------------------------------------------- touch, steps 7-9 of TOUCH.md 8.1 (8.3 steps 1-3, 14, 15)
// The four layouts at six sizes with a simulated notch: 44 px targets, no overlapping chrome, everything inside the
// safe area, one lane item on phones, the clear map share; a mode armed, a placement up and a story line forced in turn.
const NOTCH = { land: ':root { --sal: 47px; --sar: 47px; --sab: 21px; }', port: ':root { --sat: 47px; --sab: 34px; }' };
async function notch(w, h) {
  await js(`(() => { let s = document.getElementById('e2eNotch'); if (!s) { s = document.createElement('style'); s.id = 'e2eNotch'; document.head.appendChild(s); }
    s.textContent = ${JSON.stringify(w > h ? NOTCH.land : NOTCH.port)}; dispatchEvent(new Event('resize')); })()`);
  await sleep(350);
}

async function layoutRun(lay, width, height, minShare) {
  await bootTouch(width, height);
  const bad = [];
  try {
    await js(PROBE);
    await notch(width, height);
    const got = await js(`document.documentElement.dataset.layout`);
    if (got !== lay) throw new Error(`layout ${got} at ${width}x${height}, want ${lay}`);
    // nothing selected, then workers selected
    let p = await probe('empty');
    bad.push(...p.bad);
    await js(`${U}.setSelection(${workersJS}.map(e => e.id))`);
    await sleep(300);
    p = await probe('workers');
    bad.push(...p.bad);
    console.log(`    ${lay} ${width}x${height}: map clear of the HUD ${(p.share * 100).toFixed(0)}%, viewRect ${(p.rect * 100).toFixed(0)}%`);
    if (p.share < minShare) bad.push(`clear map ${(p.share * 100).toFixed(0)}% < ${Math.round(minShare * 100)}%`);
    await shot(`layout-${lay}-${width}x${height}`);
    // a mode armed (the mode bar takes the lane)
    await tapEl('#card .cmd[data-i="3"]');
    await waitFor(`${U}.mode && ${U}.mode.k === 'attack' && !document.getElementById('modeBar').hidden`, 2000, 'Attack armed');
    await sleep(300);
    p = await probe('mode');
    bad.push(...p.bad);
    if (!p.lane.includes('#modeBar')) bad.push(`the mode bar is not in the lane (${p.lane})`);
    await tapEl('#modeX');
    await waitFor(`!${U}.mode`, 2000, 'mode off');
    // a placement up: the ghost, ✓ and ✕
    await tapEl('#card .cmd[data-i="10"]');
    await sleep(150);
    await tapEl('#card .cmd[data-i="1"]');
    await waitFor(`${U}.place && !document.getElementById('placeBar').hidden`, 2000, 'touch placement');
    await sleep(300);
    p = await probe('placement');
    bad.push(...p.bad);
    await shot(`layout-${lay}-${width}x${height}-place`);
    await tapEl('#placeCancel');
    await waitFor(`!${U}.place`, 2000, 'placement cancelled');
    // ⋯: on short screens Idle, Alert and Queue fold behind it; the popover opens and closes
    if (await js(`getComputedStyle(document.getElementById('moreBtn')).display !== 'none'`)) {
      if (await js(`getComputedStyle(document.getElementById('idleBtn')).display !== 'none' && document.getElementById('idleBtn').getBoundingClientRect().width > 0`)) bad.push('⋯ shown while Idle is on the rail');
      await tapEl('#moreBtn');
      await waitFor(`document.getElementById('rail').classList.contains('more-open') && document.getElementById('idleBtn').getBoundingClientRect().width >= 44`, 2000, 'the ⋯ popover');
      p = await probe('more');
      bad.push(...p.bad.filter((s) => !/railMore|idleBtn|alertBtn|queueBtn|ringsBtn/.test(s))); // the popover is an overlay
      await tapEl('#idleBtn');
      await waitFor(`!document.getElementById('rail').classList.contains('more-open')`, 2000, 'the popover closes after a button');
    }
    // phoneL: groups 5-9 and 0 (TOUCH.md 2.2). Three filled ones inline (the tallest column), then the strip opened
    // under a tip in the lane; a map tap only closes it (an overlay: no order, the selection kept)
    if (await js(`getComputedStyle(document.getElementById('grpMore')).display !== 'none'`)) {
      await js(`(() => { const ui = ${U}, ids = ${workersJS}.map(e => e.id); ui.setSelection(ids.slice(0, 1)); for (const n of [5, 6, 7, 8]) ui.groupSet(n); ui.setSelection(ids); })()`);
      await sleep(300);
      p = await probe('inline groups');
      bad.push(...p.bad);
      await js(`(() => { const t = document.getElementById('tipSlot'); t.innerHTML = '<b>Tip</b> Select units and tap an empty group chip to save them as a group, then tap it again.'; t.hidden = false; })()`);
      await sleep(300);
      await tapEl('#grpMore');
      await waitFor(`document.getElementById('groups').classList.contains('more-open')`, 2000, 'the groups strip');
      await sleep(200);
      p = await probe('groups strip under a tip');
      bad.push(...p.bad);
      if (!p.lane.includes('#tipSlot')) bad.push(`the tip is not in the lane (${p.lane})`);
      await shot(`layout-${lay}-${width}x${height}-groups-strip`);
      const before = await js(`JSON.stringify([${U}.sel.slice().sort(), window.__sent.length])`);
      // a point of bare map (the strip may sit at the clear rectangle's centre)
      const mid = await js(`(() => { const v = ${U}.viewRect(), c = document.getElementById('game');
        for (const fx of [0.5, 0.8, 0.2, 0.65, 0.35]) for (const fy of [0.5, 0.3, 0.7]) { const x = v.left + v.w * fx, y = v.top + v.h * fy; if (document.elementFromPoint(x, y) === c) return [x, y]; }
        return [v.left + v.w / 2, v.top + v.h / 2]; })()`);
      await tap(mid[0], mid[1]);
      await waitFor(`!document.getElementById('groups').classList.contains('more-open')`, 2000, 'a map tap closes the groups strip');
      await sleep(200);
      const after = await js(`JSON.stringify([${U}.sel.slice().sort(), window.__sent.length])`);
      if (after !== before) bad.push(`the map tap that closed the groups strip also acted (${before} -> ${after})`);
      // one popover at a time: the rail's ⋯ closes the strip
      if (await js(`getComputedStyle(document.getElementById('moreBtn')).display !== 'none'`)) {
        await tapEl('#grpMore');
        await waitFor(`document.getElementById('groups').classList.contains('more-open')`, 2000, 'the groups strip again');
        await tapEl('#moreBtn');
        await waitFor(`document.getElementById('rail').classList.contains('more-open') && !document.getElementById('groups').classList.contains('more-open')`, 2000, 'the rail ⋯ replaces the groups strip');
        await tapEl('#moreBtn');
      }
      await js(`document.getElementById('tipSlot').hidden = true`);
    }
    return bad;
  } finally {
    await endTouch();
  }
}
/** the tutorial at a size: steps 1-17 with the panel never over a highlight, the chips, the rail, the strip or the
 *  placement bar; the collapsed line stays one line; a forced story line keeps the lane to one item on phones */
async function tutorialRun(width, height) {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true, screenOrientation: width > height ? { type: 'landscapePrimary', angle: 90 } : { type: 'portraitPrimary', angle: 0 } });
  await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const bad = [];
  try {
    await chrome.send('Page.navigate', { url: 'about:blank' });
    await sleep(300);
    await open('#debug');
    await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
    await js('localStorage.removeItem("rift.campaign.battle.v1")');
    await js('window.__rift.startTutorial()');
    await waitFor('window.__rift.S.tut && window.__rift.S.tut.view && window.__rift.S.ui', 8000, 'tutorial running');
    await js(PROBE);
    await notch(width, height);
    for (let n = 1; n <= 17; n++) {
      await js(`(() => { const T = window.__rift.S.tut, g = window.__rift.S.session.game; window.__rift.S.session.paused = false;
        T.tut.state.step = ${n}; T.tut.state.mark = { tick: g.tick, target: g.ents.find(e => e.owner === 0 && e.t === 'f_hub').id }; T.evaluate(true); })()`);
      await sleep(800); // the alt position follows at the HUD rate, the camera nudge 300 ms later
      const measure = () => js(`(() => { const T = window.__rift.S.tut, P = document.getElementById('tutPanel'), p = P.getBoundingClientRect();
        const ov = (r) => r.left < p.right - 1 && r.right > p.left + 1 && r.top < p.bottom - 1 && r.bottom > p.top + 1;
        const hit = (T.rects || []).filter(ov).length;
        const never = ['groups', 'rail', 'strip', 'placeBar'].filter((id) => { const e = document.getElementById(id); if (!e || e.hidden || getComputedStyle(e).display === 'none') return false; const r = e.getBoundingClientRect(); return r.width && ov(r); });
        const c = document.getElementById('tutControl'), lh = parseFloat(getComputedStyle(c).lineHeight) || 20;
        const lines = P.classList.contains('open') || c.hidden || !c.textContent ? 1 : c.getBoundingClientRect().height / lh;
        const R = (r) => [r.left, r.top, r.right, r.bottom].map(Math.round).join(',');
        return { step: T.tut.step, hit, never, lines, alt: P.classList.contains('alt'), text: c.textContent, where: 'cam ' + [window.__rift.S.ui.cam.x, window.__rift.S.ui.cam.y, window.__rift.S.ui.cam.zoom].map(v => v.toFixed(2)) + ' alt ' + T.alt + ' nudged ' + T.nudged + ' panel ' + R(p) + ' marks ' + (T.rects || []).filter(ov).map(R).join(' ') }; })()`);
      let r = await measure();
      // a mark on a walking unit can meet the panel just now: the panel moves (alt) at the HUD rate, the nudge 300 ms on
      if (r.hit) { await sleep(700); r = await measure(); }
      if (r.hit) bad.push(`step ${r.step}: ${r.hit} highlights under the panel (${r.where})`);
      if (r.never.length) bad.push(`step ${r.step}: the panel covers ${r.never.join(', ')}`);
      if (r.lines > 1.6) bad.push(`step ${r.step}: the collapsed line takes ${r.lines.toFixed(1)} lines ("${r.text}")`);
      if (n === 7) await shot(`tutorial-${width}x${height}`);
    }
    // a story line on the radio: on phones the lane still shows one item (the tutorial panel in the lane outranks it)
    await js(`(() => { const T = window.__rift.S.tut, g = window.__rift.S.session.game; T.tut.state.step = 5; T.tut.state.mark = { tick: g.tick }; T.evaluate(true);
      window.__rift.S.ui.say(['varga', 'A forced story line for the lane check.'], 'story'); })()`);
    await sleep(900);
    const p = await probe(`tutorial story ${width}x${height}`);
    bad.push(...p.bad.filter((s) => !/small/.test(s)));
    await shot(`tutorial-${width}x${height}-story`);
    return bad;
  } finally {
    await endTouch();
  }
}
const DEVICES = [
  // [layout, width, height, clear map share]: phones 55%, tablets 70% (8.3 step 3); the 375x667 phone in portrait
  // gets the accepted 375x290 map (TOUCH.md 9, question 2)
  ['phoneL', 844, 390, 0.55], ['phoneP', 390, 844, 0.55], ['phoneP', 375, 667, 0.4],
  ['desk', 1180, 820, 0.7], ['compact', 820, 1180, 0.7], ['phoneL', 667, 320, 0.55],
];
for (const [lay, w, h, share] of DEVICES) {
  await step(`touch layout: ${lay} ${w}x${h}: 44 px targets, no overlap, safe areas, one lane item on phones, clear map, the tutorial panel`, async () => {
    const bad = [...await layoutRun(lay, w, h, share), ...await tutorialRun(w, h)];
    if (bad.length) throw new Error(bad.slice(0, 12).join('; ') + (bad.length > 12 ? ` (+${bad.length - 12} more)` : ''));
  });
}
await step('touch layout: rotating keeps the world point at the view centre and re-lays the HUD (phoneL to phoneP)', async () => {
  await bootTouch(844, 390);
  try {
    await js(PROBE);
    await notch(844, 390);
    // away from the map edges, where the camera clamp may move the view
    const before = await js(`(() => { const ui = ${U}, m = ui.game.map; ui.centerOn(m.w * 128, m.h * 128); const v = ui.viewRect(); return ui.toWorld(v.left + v.w / 2, v.top + v.h / 2); })()`);
    await chrome.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true, screenOrientation: { type: 'portraitPrimary', angle: 0 } });
    await notch(390, 844);
    await sleep(400);
    const after = await js(`(() => { const ui = ${U}, v = ui.viewRect(); return { w: ui.toWorld(v.left + v.w / 2, v.top + v.h / 2), lay: document.documentElement.dataset.layout }; })()`);
    if (after.lay !== 'phoneP') throw new Error(`layout after rotating: ${after.lay}`);
    const d = Math.hypot(after.w[0] - before[0], after.w[1] - before[1]) / 256;
    if (d > 1) throw new Error(`the view centre moved ${d.toFixed(2)} tiles`);
    await js(`${U}.setSelection(${workersJS}.map(e => e.id))`);
    await sleep(300);
    const p = await probe('rotated');
    if (p.bad.length) throw new Error(p.bad.join('; '));
    await shot('layout-rotated');
  } finally {
    await endTouch();
  }
});
// ---------------------------------------------------------------- touch, steps 7-9 of TOUCH.md 8.1: the phone strip,
// the platform (6.4-6.7) and the tutorial played by touch (8.3 step 15)
await step('touch: phone portrait 375x667: portrait hint, strip and ⓘ sheet, failures and alerts off the lane, battery saver, auto-pause, menu controls, home-screen files', async () => {
  await bootTouch(375, 667);
  try {
    if ((await js(`document.documentElement.dataset.layout`)) !== 'phoneP') throw new Error('not phoneP');
    // the first portrait battle: the turn-sideways hint in the strip, remembered
    await waitFor(`!document.getElementById('stripMsg').hidden && /sideways/.test(document.getElementById('stripMsg').textContent)`, 3000, 'the portrait hint');
    if (!(await js(`JSON.parse(localStorage.getItem('rift.touch.v1')).portraitHint === true`))) throw new Error('the portrait hint is not remembered');
    // the message covers the strip's own line completely (BACKLOG "Touch strip cross-fade": it was 97 % opaque)
    const bg = await js(`getComputedStyle(document.getElementById('stripMsg')).backgroundColor`);
    if (!/^rgb\(/.test(bg)) throw new Error(`the strip message is not opaque: ${bg}`);
    await js(`document.getElementById('stripMsg').hidden = true`);
    // the strip: the empty hint, one entity, type chips, ⓘ
    await js(`${U}.setSelection([])`);
    await waitFor(`/^Tap a unit/.test(document.getElementById('stripMain').textContent)`, 2000, 'the touch empty hint in the strip');
    const w0 = await js(`${workersJS}[0].id`);
    await js(`${U}.setSelection([${w0}])`);
    await waitFor(`document.querySelector('#stripMain .sn b') && /Tap map/.test(document.getElementById('stripHint').textContent)`, 2000, 'one Engineer in the strip, with the tap hint');
    await tapEl('#stripInfo');
    await waitFor(visible('sheet'), 2000, 'the ⓘ sheet');
    const sent0 = await js(`window.__sent.length`);
    const g = await js(`(() => { const v = ${U}.viewRect(); return [v.left + v.w / 2, v.top + 30]; })()`);
    await tap(g[0], g[1]);
    await waitFor(`document.getElementById('sheet').hidden`, 2000, 'a tap outside closes the sheet');
    await sleep(200);
    if ((await js(`window.__sent.length`)) !== sent0) throw new Error('the tap that closed the sheet also gave an order');
    // several types: one chip per type; a tap on a chip narrows to it
    await js(`${U}.setSelection([...${workersJS}.map(e => e.id), ${hubJS}.id])`);
    await waitFor(`document.querySelectorAll('#stripMain .tchip').length === 2`, 2000, 'two type chips');
    await tapEl(`#stripMain .tchip[data-t="f_worker"]`);
    await waitFor(`${U}.sel.length > 1 && ${U}.selected().every(e => e.t === 'f_worker')`, 2000, 'the chip narrows to Engineers');
    // a failure of the player's own action goes to the strip; a location alert lights the Alert dot, not the lane
    await js(`${U}.hud.message('Not enough ore', 'warn')`);
    await waitFor(`!document.getElementById('stripMsg').hidden && /Not enough ore/.test(document.getElementById('stripMsg').textContent)`, 2000, 'the failure in the strip');
    await js(`(() => { const g = window.__rift.S.session.game; ${U}.handleEvents([{ k: 'attacked', owner: window.__rift.S.session.seat, x: (g.map.w >> 1) * 256, y: (g.map.h >> 1) * 256 }], ${U}.animT); })()`);
    await sleep(400);
    const al = await js(`({ dot: !document.querySelector('#alertBtn .dot').hidden || !document.querySelector('#moreBtn .dot').hidden, lane: document.querySelectorAll('#lane #alerts .alert').length })`);
    if (!al.dot || al.lane) throw new Error(`alert on a phone: ${JSON.stringify(al)}`);
    // the backing store: a phone (short side under 500 px) at most 1.5 device px per CSS px; the battery saver 1
    // (1 also once slow frames dropped the resolution, which a loaded test machine can do: lowRes)
    const dprOk = `${U}.dpr === (${U}.lowRes ? 1 : 1.5)`;
    if (!(await js(dprOk))) throw new Error(`phone dpr ${await js(`${U}.dpr`)}, want 1.5`);
    await tapEl('#menuBtn');
    await waitFor(visible('menu'), 2000, 'menu');
    const m = await js(`(() => { const sh = (id) => { const e = document.getElementById(id); return !!e && getComputedStyle(e).display !== 'none' && !e.hidden; };
      return { ctl: sh('ctlRow'), silent: sh('silentHint'), kt: getComputedStyle(document.querySelector('.keys-touch')).display !== 'none', km: getComputedStyle(document.querySelector('.keys-mouse')).display === 'none',
        full: document.getElementById('menuFull').hidden === !(document.fullscreenEnabled || document.webkitFullscreenEnabled) }; })()`);
    if (Object.values(m).some((x) => !x)) throw new Error(`pause menu on touch: ${JSON.stringify(m)}`);
    await tapEl('#menuBattery');
    await waitFor(`${U}.battery && ${U}.dpr === 1 && document.getElementById('menuBattery').getAttribute('aria-pressed') === 'true'`, 2000, 'the battery saver on');
    if (!(await js(`JSON.parse(localStorage.getItem('rift.touch.v1')).battery === true`))) throw new Error('the battery saver is not stored');
    await tapEl('#menuBattery');
    await waitFor(`!${U}.battery && ${dprOk}`, 2000, 'the battery saver off');
    // Confirm orders (3.5): the first order tap marks, a second tap on the spot gives the order, Clear drops the mark
    await tapEl('#menuConfirm');
    await waitFor(`${U}.confirmOrders && JSON.parse(localStorage.getItem('rift.touch.v1')).confirm === true`, 2000, 'Confirm orders on');
    await tapEl('#menuResume');
    await waitFor(`document.getElementById('menu').hidden && !window.__rift.S.session.paused`, 2000, 'resumed');
    await js(`${U}.setSelection(${workersJS}.slice(0, 2).map(e => e.id))`);
    await sleep(200);
    const gp = await js(`(() => { const ui = ${U}, v = ui.viewRect(); for (let y = v.top + 20; y < v.bottom - 20; y += 12) for (let x = v.left + 20; x < v.right - 20; x += 12)
      if (!ui.pick(x, y, 'touch') && document.elementFromPoint(x, y) === ui.canvas) return [x, y]; return null; })()`);
    const moves = () => js(`window.__sent.filter(c => c.t === 'smart' || c.t === 'move').length`);
    const m0 = await moves();
    await tap(gp[0], gp[1]);
    await sleep(150);
    if ((await moves()) !== m0 || !(await js(`!!${U}.pendingOrder`))) throw new Error('Confirm orders: the first tap gave an order or left no marker');
    await tapEl('#clearBtn');
    await waitFor(`!${U}.pendingOrder && ${U}.sel.length === 2`, 2000, 'Clear drops the marker and keeps the selection');
    await tap(gp[0], gp[1]);
    await sleep(400); // not a double tap
    await tap(gp[0] + 10, gp[1] + 6);
    await waitFor(`window.__sent.filter(c => c.t === 'smart' || c.t === 'move').length === ${m0} + 1`, 2000, 'the second tap gives the order');
    await js(`${U}.setConfirmOrders(false)`);
    // the page hidden: a local battle pauses; back: Resume battle
    await js(`(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); })()`);
    if (!(await js(`window.__rift.S.session.paused`))) throw new Error('hiding the page did not pause the battle');
    await js(`(() => { Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.visibilityState; })()`);
    await waitFor(visible('resumeBar'), 2000, 'Resume battle after the page came back');
    await tapEl('#resumeBtn');
    await waitFor(`!window.__rift.S.session.paused && document.getElementById('resumeBar').hidden`, 2000, 'Resume battle resumes');
    // again, but resumed from the pause menu: the Resume battle bar must not stay over the running map
    await js(`(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); })()`);
    await js(`(() => { Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.visibilityState; })()`);
    await waitFor(visible('resumeBar'), 2000, 'Resume battle after the page came back (2)');
    await tapEl('#menuBtn');
    await waitFor(visible('menu'), 2000, 'pause menu');
    await tapEl('#menuResume');
    await waitFor(`!window.__rift.S.session.paused && document.getElementById('resumeBar').hidden`, 2000, 'the menu\'s Resume also hides the Resume battle bar');
    // home-screen play: the manifest and its icons are served, the tags are in the page
    const hs = await js(`(async () => { const l = document.querySelector('link[rel=manifest]'); const r = await fetch(l.href); const mf = await r.json();
      const icons = [...mf.icons.map((i) => i.src), document.querySelector('link[rel=apple-touch-icon]').getAttribute('href')];
      const ok = await Promise.all(icons.map(async (s) => (await fetch(new URL(s, l.href))).ok));
      return { type: r.headers.get('content-type'), display: mf.display, start: mf.start_url, ok, meta: !!document.querySelector('meta[name=apple-mobile-web-app-capable][content=yes]') }; })()`);
    if (hs.display !== 'fullscreen' || hs.start !== './' || hs.ok.some((x) => !x) || !hs.meta) throw new Error(`home-screen files ${JSON.stringify(hs)}`);
    await shot('touch-phoneP-375');
  } finally {
    await endTouch();
  }
});
await step('touch: iPad landscape: a location alert (a finished structure) in the lane is tappable and centres there', async () => {
  await bootTouch(1180, 820);
  try {
    const at = await js(`(() => { const g = window.__rift.S.session.game, h = ${hubJS}; const x = Math.min(g.map.w - 12, h.tx + 30) * 256, y = Math.min(g.map.h - 12, h.ty + 20) * 256;
      ${U}.handleEvents([{ k: 'built', owner: window.__rift.S.session.seat, t: 'f_supply', x, y }], ${U}.animT); return [x, y]; })()`);
    // shown, not only there: the lane is arbitrated at the HUD rate, so #alerts stays hidden (.laneHide) for a moment
    await waitFor(`(() => { const a = document.querySelector('#lane #alerts .alert.loc'); return !!a && a.getBoundingClientRect().width > 0; })()`, 2000, 'a tappable alert in the lane');
    await tapEl('#lane #alerts .alert.loc');
    const c = await js(`(() => { const ui = ${U}, v = ui.viewRect(); return ui.toWorld(v.left + v.w / 2, v.top + v.h / 2); })()`);
    if (Math.hypot(c[0] - at[0], c[1] - at[1]) > 2 * 256) throw new Error(`the alert centred at ${c}, not ${at}`);
  } finally {
    await endTouch();
  }
});
await step('touch: iPad landscape with real finger sizes (contact radius 20 to 45 px): drag pans, tap selects', async () => {
  await bootTouch(1180, 820);
  try {
    for (const r of [21, 28, 35, 42]) {
      fingerR = r;
      const cam0 = await js(`[${U}.cam.x, ${U}.cam.y]`);
      const gx = 600, gy = 300;
      await touch('touchStart', [[gx, gy]]);
      await dragTo([[gx, gy], [gx - 30, gy], [gx - 90, gy - 15], [gx - 150, gy - 30]]);
      const cam1 = await js(`[${U}.cam.x, ${U}.cam.y]`);
      if (Math.hypot(cam1[0] - cam0[0], cam1[1] - cam0[1]) < 1) throw new Error(`a drag with a ${r} px finger radius did not pan (${cam0} -> ${cam1})`);
    }
    fingerR = 35;
    // a tap selects too: aim at the Command Yard (a worker walks out from under a tap on a loaded machine)
    const w = await js(`(() => { const ui = ${U}, h = ${hubJS}; ui.centerOn(h.x, h.y); ui.setSelection([]); window.__th = h.id; const [x, y] = ui.toScreen(h.x, h.y); return { x, y }; })()`);
    await sleep(150);
    await tap(w.x, w.y);
    await waitFor(`${U}.sel.length === 1 && ${U}.sel[0] === window.__th`, 2000, 'a tap with a 35 px finger radius selects the Command Yard');
  } finally {
    fingerR = 4;
    await endTouch();
  }
});
await step('touch: the tutorial played by touch at 844x390 (steps 3, 4, 6, 7, 8, 9, 10, 13, 15)', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
  await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const T = 'window.__rift.S.tut';
  const at = async (n) => {
    await js(`(() => { const T = ${T}, g = window.__rift.S.session.game; window.__rift.S.session.paused = false; g.players[0].ore = Math.max(g.players[0].ore, 3000); T.tut.state.step = ${n};
      T.tut.state.mark = { tick: g.tick, target: ${hubJS}.id }; T.evaluate(true); })()`);
    await sleep(500);
  };
  const done = (n, ms = 8000) => waitFor(`${T}.tut.step > ${n}`, ms, `tutorial step ${n} completes by touch`);
  const now = () => js(`document.getElementById('tutControl').textContent`);
  const expectNow = (n, want) => waitFor(`document.getElementById('tutControl').textContent === ${JSON.stringify(want)}`, 2000, `step ${n}: the collapsed line reads "${want}"`).catch(async () => { throw new Error(`step ${n} line "${await now()}", want "${want}"`); });
  /** tap an entity, centring it in the clear map first */
  const tapEnt = async (expr) => {
    const p = await js(`(() => { const ui = ${U}, e = ${expr}; ui.centerOn(e.x, e.y); return ui.toScreen(e.x, e.y); })()`);
    await sleep(150);
    await tap(p[0], p[1]);
  };
  const tapKey = async (k) => {
    const sel = await js(`(() => { const b = [...document.querySelectorAll('#card .cmd')].find((b) => { const q = b.querySelector('kbd'); return q && q.textContent === ${JSON.stringify(k)}; }); return b ? '#card .cmd[data-i="' + b.dataset.i + '"]' : null; })()`);
    if (!sel) throw new Error(`no card button ${k}`);
    await tapEl(sel);
  };
  const worker = `window.__rift.S.session.game.ents.find(e => !e.dead && e.owner === 0 && e.t === 'f_worker' && !e.inside)`;
  try {
    await chrome.send('Page.navigate', { url: 'about:blank' });
    await sleep(300);
    await open('#debug');
    await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page');
    await js('localStorage.removeItem("rift.campaign.battle.v1")');
    await js('window.__rift.startTutorial()');
    await waitFor(`${T} && ${T}.view && ${U}`, 8000, 'tutorial running');
    // 3: tap an Engineer; no hold-to-box yet (7.2)
    await at(3);
    if (await js(`${U}.touchOpts.holdBox`)) throw new Error('hold-to-box is on in step 3');
    await tapEnt(worker);
    await done(3);
    // 4: Select on the rail, then a box around the Engineers; hold-to-box is on from here
    await js(`${U}.setSelection([])`);
    await sleep(300);
    if (!(await js(`${U}.touchOpts.holdBox`))) throw new Error('hold-to-box is off in step 4');
    await expectNow(4, 'Tap Select on the rail');
    const bx = await js(`(() => { const ui = ${U}, ws = ${workersJS}; const cx = ws.reduce((s, e) => s + e.x, 0) / ws.length, cy = ws.reduce((s, e) => s + e.y, 0) / ws.length; ui.centerOn(cx, cy);
      const pts = ws.map(e => ui.toScreen(e.x, e.y)); const m = 26;
      return [Math.min(...pts.map(p => p[0])) - m, Math.min(...pts.map(p => p[1])) - m, Math.max(...pts.map(p => p[0])) + m, Math.max(...pts.map(p => p[1])) + m]; })()`);
    await tapEl('#boxBtn');
    await waitFor(`${U}.touchBox`, 1500, 'Select armed');
    await touch('touchStart', [[bx[0], bx[1]]]);
    await dragTo([[bx[0], bx[1]], [(bx[0] + bx[2]) / 2, (bx[1] + bx[3]) / 2], [bx[2], bx[3]]]);
    await done(4);
    // 6: with the mining Engineers still selected, a tap on the Yard selects it; then the Engineer button twice
    await at(6);
    await js(`${U}.setSelection(${workersJS}.map(e => e.id))`);
    await tapEnt(hubJS);
    await waitFor(`${U}.selected().length === 1 && ${U}.selected()[0].t === 'f_hub'`, 2000, 'a tap on the Yard selects it with Engineers selected');
    await expectNow(6, 'Tap the Engineer button');
    for (let i = 0; i < 3; i++) { await tapKey('E'); await sleep(250); }
    await done(6);
    // 7 and 8: Engineer, Build, the structure: the ghost appears on the mark; ✓ places it, without a drag
    // a test shortcut: an Engineer helps, and the site jumps to its last ticks
    const finish = (t) => js(`(() => { const S = window.__rift.S, x = S.session.game.ents.find(e => !e.dead && e.owner === 0 && e.t === '${t}'); if (x.done) return;
      const w = ${workersJS}.filter(e => !e.inside).sort((a, b) => Math.hypot(a.x - x.x, a.y - x.y) - Math.hypot(b.x - x.x, b.y - x.y))[0];
      S.session.send({ t: 'smart', ids: [w.id], x: x.x, y: x.y, target: x.id, q: false }); x.prog = Math.max(x.prog, window.__rift.TYPES.${t}.time - 2); })()`)
      .then(() => waitFor(`window.__rift.S.session.game.ents.some(e => !e.dead && e.owner === 0 && e.t === '${t}' && e.done)`, 30000, `the ${t} finished`));
    for (const [n, k] of [[7, 'S'], [8, 'F'], [9, 'B']]) {
      if (n === 9) await finish('f_supply'); // the Barracks needs a finished Habitat
      await at(n);
      await tapEnt(worker);
      await waitFor(`${U}.selected().some(e => e.t === 'f_worker')`, 2000, `step ${n}: an Engineer selected`);
      await tapKey('B');
      await sleep(200);
      await tapKey(k);
      await waitFor(`${U}.place && !document.getElementById('placeBar').hidden`, 2000, `step ${n}: the touch placement`);
      await expectNow(n, 'Tap ✓');
      await tapEl('#placeOk');
      await done(n).catch(async (err) => {
        throw new Error(`${err.message}: ${JSON.stringify(await js(`(() => { const ui = ${U}; return { place: ui.place, mode: ui.mode, step: ${T}.tut.step, strip: document.getElementById('stripMsg').textContent,
          sites: window.__rift.S.session.game.ents.filter(e => e.owner === 0 && window.__rift.TYPES[e.t].kind === 'building').map(e => e.t + (e.done ? '' : '*')) }; })()`))}`);
      });
    }
    // 10: three Engineers selected, a tap on the (finished) pump crews it
    await finish('f_extract');
    await at(10);
    await js(`${U}.setSelection(${workersJS}.filter(e => !e.inside).slice(0, 3).map(e => e.id))`);
    await sleep(200);
    await expectNow(10, 'Tap the pump');
    const pump = `window.__rift.S.session.game.ents.find(e => !e.dead && e.owner === 0 && e.t === 'f_extract')`;
    const crew = await js(`${U}.sel.slice()`);
    await tapEnt(pump);
    await waitFor(`(() => { const p = ${pump}, g = window.__rift.S.session.game; return ${JSON.stringify(crew)}.map(id => g.byId.get(id)).every(e => e.inside || (e.orders[0] && e.orders[0].target === p.id)); })()`, 3000, 'the tap on the pump sends the crew');
    if (await js(`${U}.selected().some(e => e.t === 'f_extract')`)) throw new Error('the tap selected the pump');
    await done(10, 40000);
    // 13: chip 1, Clear, chip 1 again
    await js(`(() => { const h = ${hubJS}; window.__rift.S.session.system({ t: 'spawn', seat: 0, type: 'f_rifle', n: 3, tx: h.tx + 4, ty: h.ty + 4 }); })()`);
    await waitFor(`window.__rift.S.session.game.ents.filter(e => !e.dead && e.owner === 0 && e.t === 'f_rifle').length >= 3`, 3000, 'riflemen');
    await at(13);
    await js(`${U}.setSelection(window.__rift.S.session.game.ents.filter(e => !e.dead && e.owner === 0 && e.t === 'f_rifle').map(e => e.id))`);
    await sleep(200);
    await tapEl('#grp1');
    await waitFor(`${U}.group(1).length >= 2`, 2000, 'chip 1 saves the squad');
    await sleep(300);
    await expectNow(13, 'Tap Clear');
    await tapEl('#clearBtn');
    await waitFor(`${U}.sel.length === 0`, 2000, 'Clear deselects');
    await sleep(400); // a second tap on a chip within PAIR_MS would centre instead
    await tapEl('#grp1');
    await done(13);
    // 15: Engineer, Repair, the damaged building
    await js(`(() => { const h = ${hubJS}; h.hp = window.__rift.TYPES[h.t].hp - 3; })()`);
    await at(15);
    await tapEnt(worker);
    await waitFor(`${U}.selected().some(e => e.t === 'f_worker')`, 2000, 'step 15: an Engineer selected');
    await tapKey('R');
    await waitFor(`${U}.mode && ${U}.mode.k === 'repair'`, 2000, 'Repair armed');
    await tapEnt(hubJS);
    await done(15, 20000);
    await shot('tutorial-by-touch');
  } finally {
    await endTouch();
  }
});
await step('touch: phone landscape: touch UI, safe areas, tap select with slop, pan, hold-to-box, tap order, double tap, a two-finger tap on the hold card, two-finger clear', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
  await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  try {
    await chrome.send('Page.navigate', { url: 'about:blank' }); // a fresh document boots with the phone's pointer
    await sleep(300);
    await open('#debug');
    await waitFor('window.__rift && !document.getElementById("home").hidden', 10000, 'home page on the phone');
    await js(`localStorage.setItem('rift.touch.v1', JSON.stringify({ coach: [1, 2, 3] }))`); // no coach bubble over the taps
    await js(`(() => { const R = window.__rift; R.openSkirmish(); R.startSkirmish(); })()`);
    await waitFor('window.__rift.S.session && window.__rift.S.session.game.tick > 20 && !document.getElementById("hud").hidden', 15000, 'touch skirmish');
    // test shortcuts: no enemy computer player, plenty of ore
    await js(`(() => { const S = window.__rift.S, g = S.session.game; for (const p of g.players) if (p.seat !== S.session.seat) p.ai = null; g.players[S.session.seat].ore = 5000; })()`);
    const st = await js(`(() => { const S = window.__rift.S; S.ui.setSelection(S.session.game.ents.filter(e => e.owner === S.session.seat && e.orders).map(e => e.id));
      return { cls: document.documentElement.className, input: document.documentElement.dataset.input, zoom: S.ui.cam.zoom, box: !document.getElementById('boxBtn').hidden, kbd: getComputedStyle(document.querySelector('#card .cmd kbd')).display }; })()`);
    if (!/touchui/.test(st.cls) || st.input !== 'touch' || st.kbd !== 'none') throw new Error(`input state ${JSON.stringify(st)}`);
    if (st.zoom !== 24) throw new Error(`phone landscape starts at zoom ${st.zoom}, not 24`);
    if (!st.box) throw new Error('the Select (box) button is hidden on touch');
    // safe areas: a notch on both sides and a home indicator keep the HUD inside
    await js(`(() => { const s = document.createElement('style'); s.id = 'e2eNotch'; s.textContent = ':root { --sal: 47px; --sar: 47px; --sab: 21px; }'; document.head.appendChild(s); dispatchEvent(new Event('resize')); })()`);
    await sleep(200);
    const out = await js(`[...document.querySelectorAll('#topbar, #bottom > *, #groups')].map((e) => [e.id, e.getBoundingClientRect()]).filter(([, r]) => r.width && (r.left < 47 - 0.5 || r.right > innerWidth - 47 + 0.5 || r.bottom > innerHeight - 21 + 0.5)).map(([id, r]) => id + ' ' + Math.round(r.left) + '..' + Math.round(r.right) + ' bottom ' + Math.round(r.bottom))`);
    // the top bar's background runs to the edge; its content is padded instead
    const bad = out.filter((s) => !s.startsWith('topbar'));
    const tb = await js(`(() => { const t = document.getElementById('topbar'), cs = getComputedStyle(t); return parseFloat(cs.paddingRight); })()`);
    if (bad.length || tb < 47) throw new Error(`HUD outside the safe area: ${bad.join(', ')}; top bar right padding ${tb}`);
    const vr = await js(`(() => { const v = window.__rift.S.ui.viewRect(); return [v.left, v.top, v.right, v.bottom]; })()`);
    if (!(vr[2] > vr[0] && vr[3] > vr[1] && vr[3] <= 390)) throw new Error(`viewRect ${vr}`);
    // the map's corners reach the clear map rect past the side columns (the camera clamp follows viewRect)
    const corners = await js(`(() => { const ui = window.__rift.S.ui, m = ui.game.map, v = ui.viewRect(), c0 = { ...ui.cam }, out = [];
      for (const [tx, ty] of [[0, 0], [m.w - 1, m.h - 1]]) { ui.centerOn((tx + 0.5) * 256, (ty + 0.5) * 256); const [x, y] = ui.toScreen((tx + 0.5) * 256, (ty + 0.5) * 256); out.push(x >= v.left && x <= v.right && y >= v.top && y <= v.bottom ? 'in' : Math.round(x) + ',' + Math.round(y)); }
      Object.assign(ui.cam, c0); return out.join(' '); })()`);
    if (corners !== 'in in') throw new Error(`a map corner stays under the HUD: ${corners} (viewRect ${vr})`);
    await shot('touch-phoneL');
    // select: a tap 1.5 drawn radii beside a worker selects it
    const w = await js(`(() => { const S = window.__rift.S, ui = S.ui, g = S.session.game, T = window.__rift.TYPES;
      const ws = g.ents.filter(e => e.owner === S.session.seat && e.orders && T[e.t].tags.includes('worker'));
      ui.centerOn(ws[0].x, ws[0].y); ui.setSelection([]);
      const [x, y] = ui.toScreen(ws[0].x, ws[0].y); const c = ui.pickCands(x, y, 'touch').find(c => c.id === ws[0].id);
      window.__tw = ws[0].id; return { x, y, r: c.r, n: ws.length }; })()`);
    const dx = Math.max(2, w.r * 1.5);
    await tap(w.x + dx, w.y);
    await waitFor(`window.__rift.S.ui.sel.length === 1`, 2000, `a tap ${dx.toFixed(1)} px beside a worker selects one`);
    // pan: a plain drag moves the camera and leaves the selection alone
    const cam0 = await js(`[window.__rift.S.ui.cam.x, window.__rift.S.ui.cam.y]`);
    const sel0 = await js(`window.__rift.S.ui.sel.join()`);
    const gx = 422, gy = 150;
    await touch('touchStart', [[gx, gy]]);
    await dragTo([[gx, gy], [gx - 20, gy], [gx - 60, gy - 10], [gx - 100, gy - 20]]);
    const cam1 = await js(`[window.__rift.S.ui.cam.x, window.__rift.S.ui.cam.y]`);
    if (Math.hypot(cam1[0] - cam0[0], cam1[1] - cam0[1]) < 1) throw new Error(`the drag did not pan (${cam0} -> ${cam1})`);
    if ((await js(`window.__rift.S.ui.sel.join()`)) !== sel0) throw new Error('the pan changed the selection');
    // hold the ground until the box starts, then drag around the workers
    const bx = await js(`(() => { const S = window.__rift.S, ui = S.ui, g = S.session.game, T = window.__rift.TYPES;
      const ws = g.ents.filter(e => e.owner === S.session.seat && e.orders && T[e.t].tags.includes('worker'));
      ui.centerOn(ws[0].x, ws[0].y); ui.setSelection([]);
      const pts = ws.map(e => ui.toScreen(e.x, e.y)); const x0 = Math.min(...pts.map(p => p[0])), x1 = Math.max(...pts.map(p => p[0])), y0 = Math.min(...pts.map(p => p[1])), y1 = Math.max(...pts.map(p => p[1]));
      for (let m = 30; m < 120; m += 6) for (const [ax, ay, bx, by] of [[x0 - m, y0 - m, x1 + m, y1 + m], [x1 + m, y0 - m, x0 - m, y1 + m], [x0 - m, y1 + m, x1 + m, y0 - m], [x1 + m, y1 + m, x0 - m, y0 - m]])
        if (ui.holdAsAt(ax, ay, 'touch').holdAs === 'box' && ax > 60 && ay > 50 && ax < innerWidth - 60 && document.elementFromPoint(ax, ay) === ui.canvas) return { a: [ax, ay], b: [bx, by], n: ws.length };
      return null; })()`);
    if (!bx) throw new Error('no free ground beside the workers to start a box');
    await hold(bx.a[0], bx.a[1], 560);
    await dragTo([bx.a, [(bx.a[0] + bx.b[0]) / 2, (bx.a[1] + bx.b[1]) / 2], bx.b]);
    const nb = await js(`window.__rift.S.ui.sel.length`);
    if (nb < Math.min(4, bx.n)) throw new Error(`hold-to-box selected ${nb} of ${bx.n} workers`);
    // a 300 ms rest, then a drag, still pans
    const sel1 = await js(`window.__rift.S.ui.sel.join()`);
    await hold(gx, gy + 40, 300);
    await dragTo([[gx, gy + 40], [gx + 60, gy + 40], [gx + 120, gy + 40]]);
    if ((await js(`window.__rift.S.ui.sel.join()`)) !== sel1) throw new Error('a rest then drag changed the selection');
    // order: with workers selected, a tap on ore gathers
    const ore = await js(`(() => { const S = window.__rift.S, ui = S.ui, g = S.session.game; const sel = ui.selected();
      const o = g.ents.filter(e => e.t === 'ore' && !e.dead).sort((a, b) => Math.hypot(a.x - sel[0].x, a.y - sel[0].y) - Math.hypot(b.x - sel[0].x, b.y - sel[0].y))[0];
      ui.centerOn(o.x, o.y); window.__ore = o.id; return ui.toScreen(o.x, o.y); })()`);
    await tap(ore[0], ore[1]);
    await waitFor(`window.__rift.S.ui.selected().every(e => e.orders[0] && e.orders[0].k === 'gather')`, 3000, 'gather orders from a tap on ore');
    // double tap a worker: every worker on screen
    // (stop the workers first, so the one tapped is not walking away from the finger)
    await js(`(() => { const S = window.__rift.S; S.session.send({ t: 'stop', ids: S.ui.sel.slice() }); S.ui.setSelection([]); })()`);
    await sleep(400);
    const w2 = await js(`(() => { const S = window.__rift.S, ui = S.ui, e = S.session.game.byId.get(window.__tw); ui.centerOn(e.x, e.y); return ui.toScreen(e.x, e.y); })()`);
    // the two taps back to back (DOUBLE_MS is 300 ms; the usual tap helper's pauses can pass it on a loaded machine)
    for (let i = 0; i < 2; i++) { await touch('touchStart', [w2]); await sleep(30); await touch('touchEnd', []); }
    await waitFor(`window.__rift.S.ui.sel.length > 1`, 2000, 'a double tap selects every worker on screen');
    // a two-finger tap while the hold card is open only closes it: no order from the second finger, the selection kept
    // (2.3.4; here, not in the iPad step: after an emulated two-finger touch, the touches of the next pages reach the
    // page as clicks only, with no pointer events, while this page's touches still work)
    const hp = await js(`(() => { const S = window.__rift.S, ui = S.ui, h = ${hubJS}; h.hp = window.__rift.TYPES[h.t].hp - 400; ui.centerOn(h.x, h.y);
      window.__sent = []; const s0 = S.session.send.bind(S.session); S.session.send = (c) => { window.__sent.push(c); s0(c); }; return ui.toScreen(h.x, h.y); })()`);
    const nsel = await js(`window.__rift.S.ui.sel.length`);
    await sleep(250);
    await hold(hp[0], hp[1], 600);
    await touch('touchEnd', []);
    await sleep(250);
    if (await js(`document.getElementById('inspect').hidden || document.getElementById('inspect').dataset.kind !== 'hold'`)) throw new Error('holding the Command Yard did not open the hold card');
    const ff = await js(`(() => { const ui = window.__rift.S.ui, v = ui.viewRect(); const ok = (x, y) => document.elementFromPoint(x, y) === ui.canvas && !ui.pick(x, y, 'touch');
      for (let y = v.top + 30; y < v.bottom - 30; y += 13) for (let x = v.left + 30; x < v.right - 100; x += 17) if (ok(x, y) && ok(x + 70, y)) return [x, y]; return null; })()`);
    if (!ff) throw new Error('no free ground for the two-finger tap');
    await touch('touchStart', [ff, [ff[0] + 70, ff[1]]]);
    await sleep(60);
    await touch('touchEnd', []);
    await sleep(300);
    if (!(await js(`document.getElementById('inspect').hidden`))) throw new Error('a two-finger tap did not close the hold card');
    const after2 = await js(`window.__sent.map(c => c.t)`);
    if (after2.length) throw new Error(`a two-finger tap on an open hold card gave orders: ${after2}`);
    if ((await js(`window.__rift.S.ui.sel.length`)) !== nsel) throw new Error('a two-finger tap on an open hold card changed the selection');
    // two-finger tap clears the selection
    await touch('touchStart', [[300, 150]]);
    await touch('touchStart', [[300, 150], [380, 160]]);
    await sleep(40);
    await touch('touchEnd', []);
    await waitFor(`window.__rift.S.ui.sel.length === 0`, 2000, 'a two-finger tap clears the selection');
    // pinch last (an emulated pinch can stop later touches): zoom in around the midpoint
    const z0 = await js(`window.__rift.S.ui.cam.zoom`);
    await touch('touchStart', [[380, 180]]);
    await touch('touchStart', [[380, 180], [460, 180]]);
    for (let i = 1; i <= 8; i++) { await touch('touchMove', [[380 - i * 8, 180], [460 + i * 8, 180]]); await sleep(16); }
    await touch('touchEnd', []);
    const z1 = await js(`window.__rift.S.ui.cam.zoom`);
    if (!(z1 > z0 * 1.3)) throw new Error(`pinch zoom ${z0} -> ${z1}`);
    // a pinch that starts on the command card: no tooltip from the first finger's hold, nothing pressed, and the
    // next tap still works (the hold timer used to fire a tooltip overlay that swallowed it)
    await js(`(() => { const S = window.__rift.S; S.ui.setSelection(S.session.game.ents.filter(e => e.owner === S.session.seat && e.t === 'f_worker').map(e => e.id)); })()`);
    await sleep(300);
    const cr = await rectOf('#card');
    await touch('touchStart', [[cr[0] - 20, cr[1]]]);
    await touch('touchStart', [[cr[0] - 20, cr[1]], [cr[0] + 20, cr[1]]]);
    for (let i = 1; i <= 8; i++) { await touch('touchMove', [[cr[0] - 20 - i * 4, cr[1]], [cr[0] + 20 + i * 4, cr[1]]]); await sleep(16); }
    await touch('touchEnd', []);
    await sleep(800);
    const after = await js(`(() => { const ui = window.__rift.S.ui; return { tip: !document.getElementById('tip').hidden, overlay: !!ui.hud.overlayOpen(), mode: ui.mode, place: !!ui.place }; })()`);
    if (after.tip || after.overlay || after.mode || after.place) throw new Error(`a pinch on the card left ${JSON.stringify(after)}`);
    await tapEl('#menuBtn');
    await waitFor(`!document.getElementById('menu').hidden`, 2000, 'the tap after a pinch on the card opens the menu');
    await shot('touch-phoneL-end');
  } finally {
    await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await chrome.send('Emulation.clearDeviceMetricsOverride');
    await js('window.__rift && window.__rift.S.ui && document.getElementById("menuQuit").click()').catch(() => {});
  }
});
await step('about page renders the unit reference', async () => {
  await open('about.html');
  // per faction: units, structures and research (since Deep Tier M3); Deep Tier rows tagged, the preview section there
  await waitFor('document.querySelectorAll("#ref table").length === 9', 5000, 'reference tables');
  const info = await js(`({ deep: document.querySelectorAll('#ref .deep').length, sec: !!document.getElementById('deep'), names: ['Crane Hall', 'Taproot', 'Lens Garden', 'Long Barrels', 'Resonant Shields', 'Skysail Facets', 'Carapace III'].filter((n) => !document.getElementById('ref').textContent.includes(n)) })`);
  if (info.deep < 3 + 2 * 3 + 6 || !info.sec || info.names.length) throw new Error(`about page: ${JSON.stringify(info)}`);
  // Chapter 2's kit-only objective is no structure a player builds: not in the reference
  if (await js('document.getElementById("ref").textContent.includes("Sink Governor")')) throw new Error('the Sink Governor is listed');
  await shot('about');
});
await step('about page on a 390 px phone: no sideways scroll (the reference tables fit or scroll inside their box)', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  try {
    await open('about.html');
    await waitFor('document.querySelectorAll("#ref table").length === 9', 5000, 'reference tables');
    // a mobile page wider than its content widens the layout viewport (innerWidth follows), so compare with 390
    const w = await js(`({ sw: document.documentElement.scrollWidth, tables: [...document.querySelectorAll('#ref table')].map((t) => Math.round(t.getBoundingClientRect().width)), empty: [...document.querySelectorAll('#ref tr')].filter((r) => r.cells[0].tagName === 'TD' && !r.cells[0].innerHTML).length })`);
    if (w.sw > 390) throw new Error(`the page is ${w.sw} px wide at 390: tables ${w.tables.join(', ')}`);
    if (w.empty) throw new Error(`${w.empty} reference rows with an empty icon cell`);
    await shot('about-phone');
  } finally {
    await chrome.send('Emulation.clearDeviceMetricsOverride');
  }
});
await step('no console errors', async () => {
  const errs = chrome.errors.filter((e) => !/favicon/.test(e));
  if (errs.length) throw new Error(errs.slice(0, 5).join('\n'));
});

await chrome.stop();
await server.stop();
const failed = results.filter((r) => r[0] === 'FAIL').length;
const skipped = results.filter((r) => r[0] === 'skip').length;
console.log(failed ? `${failed} failed` : `all e2e steps passed${skipped ? ` (${skipped} skipped)` : ''}`);
process.exit(failed ? 1 : 0);
