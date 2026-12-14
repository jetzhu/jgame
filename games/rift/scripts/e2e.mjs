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
await step('campaign: new campaign, skip the tutorial, the star map shows the first report', async () => {
  await open('#debug');
  await js('localStorage.removeItem("rift.campaign.v1"); localStorage.removeItem("rift.campaign.battle.v1")');
  await open('#debug');
  await click('#btnCampaign');
  await waitFor(visible('campaign'), 3000, 'campaign menu');
  await click('#cmpNew');
  await waitFor(visible('actcard'), 3000, 'opening card');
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
});
await step('campaign: open a target card, launch, force a win, debrief, enemy phase, next report', async () => {
  await launchFromCard('tallow');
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
        await js('location.reload()');
        await waitFor('window.__riftCampaign && document.getElementById("btnCampaign")', 5000, 'reloaded');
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
  await shot('campaign-epilogue');
});
await step('campaign: at phone size the briefing and the debrief fit with their buttons reachable', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 2, mobile: true });
  await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await js('localStorage.removeItem("rift.campaign.v1"); localStorage.removeItem("rift.campaign.battle.v1")');
  await open('#debug');
  await js(`(() => { const c = ${C}.campaign; c.newCampaign(); c.tutorialEnded('skipped'); })()`);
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
