// Browser smoke test: drives headless Chrome over the DevTools protocol against a running jcode server.
// Not part of `npm test` (CI and deploy must not need Chrome). Run after `npm run build`:
//   npm run e2e                                   # starts server.js on a free port
//   JCODE_URL=https://jgame.duckdns.org/jcode/ npm run e2e      # against the live site
// Options: CHROME=/path/to/chrome, SHOTS=dir (save screenshots).
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir, removeDir, removeProfile, trackChild, sweepStale } from '../test/support/cleanup.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME || 'google-chrome';
const SHOTS = process.env.SHOTS || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

sweepStale({ log: (m) => console.log(`cleanup: ${m}`) }); // left by earlier runs that were killed

async function startServer() {
  const data = tempDir('e2e-data');
  const proc = trackChild(
    spawn(process.execPath, ['server.js'], {
      cwd: path.join(here, '..'),
      env: { ...process.env, PORT: '0', JCODE_DATA: data, JCODE_AI_MOCK: '1', JCODE_MAIL_MOCK: '1', JCODE_FORGOT_JITTER_MS: '0', JCODE_EXIT_WITH_PARENT: '1' },
    }),
  );
  const base = await new Promise((resolve, reject) => {
    proc.stdout.on('data', (d) => {
      const m = String(d).match(/http:\/\/[\d.]+:\d+/);
      if (m) resolve(m[0] + '/');
    });
    proc.on('exit', (c) => reject(new Error(`server exited ${c}`)));
  });
  return {
    base,
    data,
    stop: () => {
      proc.kill();
      removeDir(data);
    },
  };
}

async function startChrome() {
  const profile = tempDir('e2e');
  const proc = trackChild(spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--window-size=1000,1200', 'about:blank']));
  const port = await new Promise((resolve, reject) => {
    proc.stderr.on('data', (d) => {
      const m = String(d).match(/ws:\/\/[^:]+:(\d+)\//);
      if (m) resolve(m[1]);
    });
    proc.on('exit', (c) => reject(new Error(`chrome exited ${c}`)));
  });
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    }
  });
  // Every call has a time limit: a call Chrome never answers fails the step instead of stalling the whole run.
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const i = ++id;
      const timer = setTimeout(() => {
        pending.delete(i);
        reject(new Error(`${method}: no answer from Chrome after 30 s`));
      }, 30000);
      pending.set(i, (m) => {
        clearTimeout(timer);
        if (m.error) reject(new Error(`${method}: ${m.error.message}`));
        else resolve(m.result);
      });
      ws.send(JSON.stringify({ id: i, method, params }));
    });
  await send('Page.enable');
  await send('Runtime.enable');
  return {
    send,
    async stop() {
      ws.close();
      const exited = new Promise((r) => proc.once('exit', r));
      proc.kill();
      await exited;
      await removeProfile(profile);
    },
  };
}

// Against the live site the account steps are skipped: they would create accounts in the real database.
const { base, data: dataDir, stop: stopServer } = process.env.JCODE_URL ? { base: process.env.JCODE_URL, stop() {} } : await startServer();
const chrome = await startChrome();

async function js(expr) {
  const r = await chrome.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`${expr}\n→ ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
  return r.result.value;
}
async function waitFor(expr, ms = 30000, what = expr) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    // while a page is being replaced there is briefly nowhere to run the check: try again
    if (await js(`!!(${expr})`).catch((e) => (/context|navigat|Inspected target/i.test(e.message) ? false : Promise.reject(e)))) return;
    await sleep(100);
  }
  throw new Error(`timed out waiting for: ${what}`);
}
/**
 * Go to a URL and wait until the new page is the one being checked. Right after Page.navigate the old page is still
 * there for a moment, so a check could pass on it (two pages can have the same password box) and the test would then
 * type into a page about to go away. A new document is told apart by a mark left on the old one; a change of hash
 * on the same page gets a moment to redraw.
 */
async function navigate(url) {
  await js('window.__e2eOld = true').catch(() => {});
  const r = await chrome.send('Page.navigate', { url });
  if (r.loaderId) {
    await waitFor('!window.__e2eOld && document.readyState === "complete"', 30000, `the new page ${url}`);
  } else {
    await waitFor(`location.href === ${JSON.stringify(url)}`, 5000, `the hash ${url}`);
    await sleep(150);
  }
}
async function go(hash, setup = '') {
  await navigate(base);
  if (setup) await js(setup);
  await navigate(base + hash);
  await waitFor('document.querySelector(".cm-content") || document.querySelector("#system-check") || document.querySelector(".problem-list li, .learn .unit-main")');
}
/** Open a page and wait for something on it (account pages have no editor). */
async function open(hash, ready) {
  await navigate(base + hash);
  await waitFor(ready, 15000, ready);
}
/** Type into an input or select the way a person would (fires the input event Preact listens to). */
const fill = (sel, value) =>
  js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) throw new Error("no ${sel}");
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); })()`);
const submit = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).requestSubmit()`);
/** "Confirm it's you": type the password into the box the site settings, invites and reset links show first. */
const confirmIt = async (password) => {
  await waitFor('document.querySelector("#sudo-password")', 10000, "confirm it's you");
  await fill('#sudo-password', password);
  await submit('#sudo form');
  await waitFor('!document.querySelector("#sudo")', 10000, 'confirmed');
};
const text = (sel) => js(`[...document.querySelectorAll(${JSON.stringify(sel)})].map(e => e.innerText).join("\\n")`);
const click = (label) =>
  js(`(() => { const b = [...document.querySelectorAll("button")].find(b => b.innerText.includes(${JSON.stringify(label)})); if (!b) throw new Error("no button ${label}"); b.click(); })()`);
const answer = (value) =>
  js(`(() => { const i = document.querySelector(".answer input"); i.value = ${JSON.stringify(value)}; i.form.requestSubmit(); })()`);
const pyReady = () => waitFor('document.querySelector(".py-status.ready")', 60000, 'Python ready');
const setCode = (key, code) => `localStorage.setItem("jcode.code.${key}", ${JSON.stringify(code)})`;
/** A guest's playground with one program (started from the "hello" example, so Start over goes back to it). */
const setPlay = (code) =>
  `localStorage.setItem("jcode.programs", ${JSON.stringify(JSON.stringify([{ id: 1, name: 'Test', code, example: 'hello', updated_at: 1 }]))}); localStorage.setItem("jcode.program.current.guest", "1")`;
const doc = () => js('[...document.querySelectorAll(".editor:not(.readonly) .cm-line")].map(l => l.textContent).join("\\n")');
/** Wait (up to 3 s) for the editor's code to pass a check: the editor redraws a moment after a button changes it. */
async function docSoon(ok, what) {
  const until = Date.now() + 3000;
  let d = await doc();
  while (!ok(d) && Date.now() < until) {
    await sleep(50);
    d = await doc();
  }
  expect(ok(d), `${what}: ${JSON.stringify(d)}`);
}
/** Press a key in the focused element, the way a keyboard does (keyDown + keyUp). */
async function press(key, code = key, keyCode = 0) {
  const k = { key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode };
  await chrome.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...k });
  if (key === 'Enter') await chrome.send('Input.dispatchKeyEvent', { type: 'char', text: '\r', ...k });
  await chrome.send('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
}
/** A screenshot of the whole page, or with {window: true} only what is on screen. */
async function shot(name, { window = false } = {}) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: !window });
  fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
}

const results = [];
async function step(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push(['ok', name, Date.now() - t0]);
    console.log(`  ✔ ${name} (${Date.now() - t0} ms)`);
  } catch (e) {
    results.push(['FAIL', name]);
    console.log(`  ✖ ${name}\n    ${e.message}`);
    await shot(`fail-${name.replace(/\W+/g, '-')}`);
  }
}
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

console.log(`jcode e2e against ${base}`);
await step('home: isolated, Python loads', async () => {
  await go('', 'localStorage.clear()');
  await waitFor('document.querySelector("#system-check")?.dataset.ok === "true"', 5000, 'system check ok');
  await pyReady();
  await shot('home');
});

await step('help: the Microsoft sign-in guide, in English and Chinese', async () => {
  await go('', 'localStorage.clear()');
  await open('#/help/mail-microsoft', 'document.querySelector(".guide-page h2")');
  expect((await text('.guide-page h2')).includes('Sign in with Microsoft'), 'English title');
  expect((await js('document.querySelectorAll(".guide-page section.card").length')) === 8, 'need, five parts, fixes, later');
  expect((await text('#guide-dir')).includes('azure.microsoft.com/free'), 'the Azure free account part');
  expect((await text('#guide-auth')).includes('oauth2/nativeclient'), 'the redirect address to tick');
  await shot('guide-microsoft');
  await js('localStorage.setItem("jcode.locale", "zh")');
  await navigate(base);
  await open('#/help/mail-microsoft', 'document.querySelector(".guide-page h2")?.innerText.includes("登录")');
  await shot('guide-microsoft-zh');
  await go('', 'localStorage.clear()');
});

await step('playground: input() prompts are answered inline', async () => {
  await go('#/play', 'localStorage.clear()');
  await pyReady();
  await click('Run');
  await waitFor('document.querySelector(".answer input")');
  await answer('Mia');
  await waitFor('document.querySelector(".console").innerText.includes("How old")');
  await answer('12');
  await waitFor('document.querySelector(".console").innerText.includes("Program finished")');
  const out = await text('.console');
  expect(out.includes('Hi Mia') && out.includes("12 <class 'str'>"), out);
  await shot('playground');
});

await step('playground: show types', async () => {
  await go('#/play', setPlay('print(5, "5")'));
  await pyReady();
  await js('document.querySelector(".toggle input").click()');
  await click('Run');
  await waitFor('document.querySelector(".console").innerText.includes("finished")');
  const out = await text('.console');
  expect(out.includes("5 ‹int› '5' ‹str›"), out);
});

await step('playground: an endless loop hits the time limit, then Run works again', async () => {
  await go('#/play', setPlay('print("go")\nwhile True:\n    pass'));
  await pyReady();
  await click('Run');
  await waitFor('document.querySelector(".console").innerText.includes("Time")', 9000, 'timeout note');
  await waitFor('document.querySelector(".py-status.ready")', 3000);
  const out = await text('.console');
  expect(out.startsWith('go'), out);
  expect(!(await js('document.querySelector(".py-status").innerText')).includes('Restarting'), 'no restart needed');
  await click('Run');
  await waitFor('document.querySelector(".console").innerText.includes("Time")', 9000);
  await shot('timeout');
});

await step('playground: Stop', async () => {
  await go('#/play', setPlay('i = 0\nwhile True:\n    i += 1'));
  await pyReady();
  await click('Run');
  await sleep(700);
  await click('Stop');
  await waitFor('document.querySelector(".console").innerText.includes("Stopped")', 3000);
});

await step('playground: a flood of output keeps the start and the end; "Keep more output"; the size is remembered', async () => {
  // all of the output, including blocks off screen (which innerText leaves out: the page skips drawing them)
  const allOut = () => js('[...document.querySelector(".console").childNodes].map((n) => n.textContent + (n.classList?.contains("note") ? "\\n" : "")).join("")');
  const setSize = (id) => js(`(() => { const s = document.querySelector(".out-size select"); s.value = ${JSON.stringify(id)}; s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
  await go('#/play', setPlay('for i in range(30000):\n    print("line", i)\nprint("the end")') + '; localStorage.removeItem("jcode.outputSize")');
  await pyReady();
  expect((await js('document.querySelector(".out-size select")?.value')) === 'normal', 'normal size by default');
  await click('Run');
  await waitFor('document.querySelector(".console").innerText.includes("Program finished")', 15000, 'finished');
  let out = await allOut();
  const at = (s) => out.indexOf(s);
  expect(at('line 0\n') === 0 && at('lines skipped') > 0 && at('line 29999\nthe end') > at('lines skipped'), `start, skipped, end: ${out.slice(0, 80)} … ${out.slice(-300)}`);
  expect(out.includes('more than 100,000 characters'), 'the cut-off note says the size');
  await shot('output-skipped');
  const atBottom = () => js('(() => { const c = document.querySelector(".console"); return c.scrollHeight - c.scrollTop - c.clientHeight < 40; })()');
  await sleep(300);
  expect(await atBottom(), 'the output is scrolled to its end');
  await click('Keep more output');
  await waitFor('document.querySelector(".console").innerText.includes("Output length is now")', 3000, 'size changed note');
  expect((await js('document.activeElement?.closest(".runbar") !== null')), 'Run has the focus next');
  expect((await js('document.querySelector(".out-size select").value')) === 'more', 'picker shows More');
  await click('Run');
  await waitFor('document.querySelector(".console").innerText.includes("Program finished")', 15000, 'finished at More');
  out = await allOut();
  expect(!out.includes('skipped') && out.includes('line 15000\n') && out.includes('the end'), `everything kept at More: ${out.slice(-200)}`);
  await go('#/play');
  await pyReady();
  expect((await js('document.querySelector(".out-size select").value')) === 'more', 'remembered after a reload');
  // the largest size with an endless flood: the time limit still stops it, the end is shown and the page keeps up
  await go('#/play', setPlay('i = 0\nwhile True:\n    print("spam", i)\n    i += 1'));
  await pyReady();
  await setSize('most');
  const t0 = Date.now();
  await click('Run');
  await waitFor('document.querySelector(".console").innerText.includes("Time")', 20000, 'time limit note at Most');
  const took = Date.now() - t0;
  out = await allOut();
  expect(/lines skipped[\s\S]*spam \d+\n/.test(out), `end shown after the skip: ${out.slice(-200)}`);
  expect(took < 12000, `stopped and shown in ${took} ms`);
  expect(!(await js('[...document.querySelectorAll(".console button")].some((b) => b.innerText.includes("Keep more"))')), 'no "Keep more" for an endless loop');
  await sleep(300);
  expect(await atBottom(), 'the output is at its end after the time limit');
  const t1 = Date.now();
  await js('1 + 1');
  expect(Date.now() - t1 < 1000, 'the page answers');
  await setSize('normal');
  expect((await js('localStorage.getItem("jcode.outputSize")')) === null, 'back to normal clears the setting');
  // a smaller size after a cut-off run doesn't promise more
  await go('#/play', setPlay('for i in range(60000):\n    print("line", i)') + '; localStorage.setItem("jcode.outputSize", "more")');
  await pyReady();
  await click('Run');
  await waitFor('document.querySelector(".console").innerText.includes("Program finished")', 15000, 'finished at More');
  await setSize('normal');
  await sleep(200);
  expect(!(await allOut()).includes('see more') && !(await allOut()).includes('Keep more'), 'nothing promises more after a smaller size');
  // long output reserves the height it really takes (tabs, Chinese, words that wrap), and a long list stays whole
  for (const code of ['for i in range(1500):\n    print("你好世界" * 10, "\\t".join(["ab"] * 6), "word " * 30)', 'print(list(range(10000)))']) {
    await go('#/play', setPlay(code) + '; localStorage.setItem("jcode.outputSize", "more")');
    await pyReady();
    await click('Run');
    await waitFor('document.querySelector(".console").innerText.includes("Program finished")', 15000, 'finished');
    await sleep(300);
    const h = await js('(async () => { const c = document.querySelector(".console"); const est = c.scrollHeight; c.querySelectorAll(".blk").forEach((b) => (b.style.contentVisibility = "visible")); await new Promise((r) => requestAnimationFrame(r)); return { est, real: c.scrollHeight, blocks: c.querySelectorAll(".blk").length }; })()');
    expect(Math.abs(h.est - h.real) <= 2, `reserved ${h.est} px, really ${h.real} px`);
    if (code.startsWith('print(list')) expect(h.blocks === 0 || (await allOut()).includes('2912, 2913'), 'the list is not cut');
  }
  // Python stuck in one long calculation is restarted: the "end will show" note says the end was lost instead
  await go('#/play', setPlay('for i in range(30000):\n    print("line", i)\nx = sum(range(10 ** 12))') + '; localStorage.removeItem("jcode.outputSize")');
  await pyReady();
  await click('Run');
  await waitFor('document.querySelector(".console").innerText.includes("Time")', 20000, 'time limit');
  out = await allOut();
  expect(out.includes('stopped before its end could be shown') && !out.includes('will show when the program finishes'), `lost end explained: ${out.slice(-300)}`);
  await pyReady();
});

await step('playground: an error highlights its line', async () => {
  await go('#/play', setPlay('a = "3"\nb = 4\nprint(a + b)'));
  await pyReady();
  await click('Run');
  await waitFor('document.querySelector(".error-panel")');
  const err = await text('.error-panel');
  expect(err.includes('TypeError') && err.includes('line 3'), err);
  const lines = await js('[...document.querySelectorAll(".cm-line")].map(l => l.classList.contains("cm-error-line"))');
  expect(JSON.stringify(lines) === '[false,false,true]', `error line marks ${JSON.stringify(lines)}`);
  // what it usually means, in plain words, and the line label jumps to the line
  await waitFor('document.querySelector(".error-help")', 5000, 'error help');
  expect((await text('.error-help')).includes('What this usually means'), await text('.error-panel'));
  await js('document.querySelector(".error-panel .pill-btn").click()');
  const at = await js('(() => { const s = getSelection(); const line = s.anchorNode?.parentElement?.closest(".cm-line"); return { focus: document.activeElement?.classList.contains("cm-content"), line: line?.textContent }; })()');
  expect(at.focus && at.line === 'print(a + b)', `line jump: ${JSON.stringify(at)}`);
  await shot('error');
});

await step('playground: the endless-loop note explains why', async () => {
  await go('#/play', setPlay('n = 0\nwhile n < 5:\n    print(n)'));
  await pyReady();
  await click('Run');
  await waitFor('document.querySelector(".work-out .coach")', 9000, 'loop help, as soon as the time limit hits');
  expect((await text('.work-out .coach')).toLowerCase().includes('loop'), await text('.work-out .coach'));
});

await step('playground: Return makes a new line; Tab takes the suggestion', async () => {
  await go('#/play', setPlay(''));
  await pyReady();
  await js('document.querySelector(".cm-content").focus()');
  await chrome.send('Input.insertText', { text: 'pri' });
  await waitFor('document.querySelector(".cm-tooltip-autocomplete")', 5000, 'suggestions');
  await sleep(300); // a suggestion list only takes keys once it has been open a moment
  await press('Enter', 'Enter', 13);
  await docSoon((d) => d === 'pri\n', `Return`);
  await waitFor('!document.querySelector(".cm-tooltip-autocomplete")', 3000, 'the list closes on a new line');
  await chrome.send('Input.insertText', { text: 'pri' });
  await waitFor('document.querySelector(".cm-tooltip-autocomplete")', 5000, 'suggestions again');
  await sleep(300);
  await press('Tab', 'Tab', 9);
  await docSoon((d) => d.split('\n')[1]?.startsWith('print'), `Tab`);
});

await step('playground: my programs — examples, new, rename, switch, delete, kept after a reload', async () => {
  await go('#/play', 'localStorage.clear()');
  await pyReady();
  expect((await text('.program-pick')).includes('My program'), await text('.program-bar'));
  await fill('select.examples', 'dice');
  await waitFor('document.querySelector(".program-pick select").selectedOptions[0]?.innerText === "Dice roller"', 5000, 'dice program');
  await waitFor('document.querySelector(".cm-content")?.innerText.startsWith("import random")', 5000, 'dice code');
  await click('Run');
  await waitFor('document.querySelector(".console").innerText.includes("Total:")', 15000, 'dice output');
  await click('Clear');
  expect((await text('.console')).includes('Output appears here'), 'Clear empties the output');
  await click('Rename');
  await fill('.program-bar input[type=text]', 'My dice');
  await submit('.program-bar form');
  await waitFor('document.querySelector(".program-pick select").selectedOptions[0]?.innerText === "My dice"', 5000, 'renamed');
  await click('New');
  await waitFor('document.querySelectorAll(".program-pick option").length === 3 && document.querySelector(".cm-content")?.innerText.trim() === ""', 5000, 'a third program, empty');
  await js('document.querySelector(".cm-content").focus()');
  await chrome.send('Input.insertText', { text: 'print("new one")' });
  await sleep(500);
  const ids = await js('[...document.querySelectorAll(".program-pick option")].map(o => [o.value, o.innerText])');
  await fill('.program-pick select', ids.find(([, n]) => n === 'My dice')[0]);
  await waitFor('document.querySelector(".cm-content")?.innerText.startsWith("import random")', 5000, 'back to the dice code');
  await chrome.send('Page.reload');
  await waitFor('document.querySelector(".cm-content")', 15000);
  expect((await js('document.querySelector(".program-pick select").selectedOptions[0]?.innerText')) === 'My dice', 'the open program is remembered');
  await fill('.program-pick select', ids.find(([, n]) => n === 'New program')[0]);
  await waitFor('document.querySelector(".cm-content")?.innerText === \'print("new one")\'', 5000, 'the new program kept its code');
  await click('Delete');
  await waitFor('document.querySelector(".program-row.confirm")', 3000, 'delete asks first');
  await click('Yes, delete it');
  await waitFor('document.querySelectorAll(".program-pick option").length === 2', 5000, 'deleted');
  await shot('programs');
});

await step('playground: text size, and code beside its output on a wide screen', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  try {
    await go('#/play', setPlay('print("hi")'));
    await pyReady();
    const side = await js('(() => { const a = document.querySelector(".work-code").getBoundingClientRect(), b = document.querySelector(".work-out").getBoundingClientRect(); return b.left >= a.right - 1 && Math.abs(b.top - a.top) < 120; })()');
    expect(side, 'output beside the code');
    const before = await js('getComputedStyle(document.querySelector(".cm-editor")).fontSize');
    await js('document.querySelector(\'[aria-label="Bigger text"]\').click()');
    const after = await js('getComputedStyle(document.querySelector(".cm-editor")).fontSize');
    expect(parseFloat(after) > parseFloat(before), `size ${before} → ${after}`);
    await chrome.send('Page.reload');
    await waitFor('document.querySelector(".cm-editor")', 15000);
    expect((await js('getComputedStyle(document.querySelector(".cm-editor")).fontSize')) === after, 'the size is remembered');
    await js('document.querySelector(\'[aria-label="Smaller text"]\').click()');
    await shot('wide');
  } finally {
    await chrome.send('Emulation.clearDeviceMetricsOverride');
  }
});

await step('playground layout: full width, drag the divider (mouse, finger, keys), output below, focus', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  const ratio = () => js('Number(document.querySelector(".split").dataset.ratio)');
  const gutterAt = () => js('(() => { const b = document.querySelector(".gutter").getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + Math.min(b.height / 2, 300) }; })()');
  try {
    await js('localStorage.removeItem("jcode.layout.play")');
    await go('#/play', setPlay('print("hi")'));
    await waitFor('document.querySelector(".split.side .gutter")', 8000, 'a divider on a wide screen');
    const w = await js('document.querySelector(".split").getBoundingClientRect().width');
    expect(w >= 1920 - 2 * 40, `the playground uses the window's width (${w}px)`);
    expect((await ratio()) === 55, `starts at 55% (${await ratio()})`);
    const runOnScreen = () => js('document.querySelector(".work-code .runbar .primary").getBoundingClientRect().bottom <= innerHeight');
    expect(await runOnScreen(), 'Run is on screen');
    // drag with a mouse
    let p = await gutterAt();
    await chrome.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', buttons: 1, clickCount: 1 });
    for (const x of [p.x - 100, p.x - 250, p.x - 400]) await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: p.y, button: 'left', buttons: 1 });
    await chrome.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x - 400, y: p.y, button: 'left', buttons: 0, clickCount: 1 });
    const dragged = await ratio();
    expect(dragged < 40 && dragged > 25, `dragged left to ${dragged}%`);
    const sel = await js('String(getSelection())');
    expect(!sel, `dragging selected no text (${JSON.stringify(sel)})`);
    await chrome.send('Page.reload');
    await waitFor('document.querySelector(".split.side .gutter")', 15000);
    expect((await ratio()) === dragged, 'the divider stays where it was put');
    // keys: arrows move it, Enter puts it back
    await js('document.querySelector(".gutter").focus()');
    await chrome.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
    await chrome.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
    expect((await ratio()) > dragged, 'an arrow key moves it');
    expect((await js('document.querySelector(".gutter").getAttribute("aria-valuenow")')) == String(await ratio()), 'the divider says where it is');
    // never so far that a pane gets too narrow
    for (let i = 0; i < 3; i++) {
      await chrome.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
      await chrome.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
    }
    const outW = await js('document.querySelector(".work-out").getBoundingClientRect().width');
    expect(outW >= 299, `the output keeps its room (${outW}px)`);
    p = await gutterAt();
    await chrome.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', buttons: 1, clickCount: 1 });
    await chrome.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', buttons: 0, clickCount: 1 });
    await chrome.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', buttons: 1, clickCount: 2 });
    await chrome.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', buttons: 0, clickCount: 2 });
    expect((await ratio()) === 55, `a double-click puts it back (${await ratio()})`);
    await shot('play-wide');
    // the output below the code, remembered
    await js('document.querySelector(\'.layout-tools [aria-label="Put the output below the code"]\').click()');
    await waitFor('document.querySelector(".split.stack") && !document.querySelector(".gutter")', 3000, 'output below');
    expect(await js('document.querySelector(".work-out").getBoundingClientRect().top >= document.querySelector(".work-code").getBoundingClientRect().bottom - 1'), 'the output is below');
    await chrome.send('Page.reload');
    await waitFor('document.querySelector(".split.stack .cm-editor")', 15000, 'still below after a reload');
    await js('document.querySelector(\'.layout-tools [aria-label="Put the output beside the code"]\').click()');
    await waitFor('document.querySelector(".split.side .gutter")', 3000, 'beside again');
    // focus: only the code and the output, Esc to leave
    await js('document.querySelector(".layout-tools .focus-toggle").click()');
    await waitFor('document.body.classList.contains("focus-mode")', 2000);
    expect(await js('getComputedStyle(document.querySelector("#app > .top")).display === "none" && getComputedStyle(document.querySelector(".play-page > .page-title")).display === "none"'), 'the header and title are hidden');
    // the panes are resized a frame after the header goes away
    await waitFor('document.querySelector(".cm-editor").getBoundingClientRect().height > 700', 2000, 'the code fills the window');
    expect(await runOnScreen(), 'Run is on screen in focus view');
    await shot('play-focus');
    await js('document.querySelector(".cm-content").focus()'); // Esc works while typing in the code too
    await chrome.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await chrome.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await waitFor('!document.body.classList.contains("focus-mode")', 2000, 'Esc leaves focus');
    // leaving the page leaves focus too
    await js('document.querySelector(".layout-tools .focus-toggle").click()');
    await waitFor('document.body.classList.contains("focus-mode")', 2000);
    await js('location.hash = "#/learn"');
    await waitFor('!document.body.classList.contains("focus-mode") && getComputedStyle(document.querySelector("#app > .top")).display !== "none"', 4000, 'the header is back on another page');
    // a small laptop: still beside, with Run on screen
    await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await go('#/play', setPlay('print("hi")'));
    await waitFor('document.querySelector(".split.side .gutter")', 8000, 'beside on a small laptop');
    expect(await runOnScreen(), 'Run is on screen on a 1366x768 laptop');
    // a finger on a landscape iPad
    await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1180, height: 820, deviceScaleFactor: 1, mobile: true });
    await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await go('#/play', setPlay('print("hi")'));
    await waitFor('document.querySelector(".split.side .gutter")', 8000, 'beside on a landscape iPad');
    expect(await runOnScreen(), 'Run is on screen on a landscape iPad');
    await shot('play-ipad-top', { window: true });
    // scrolling the page down (a wheel stands in for a finger here): the header goes away and the code and output get the whole screen
    const toPanes = await js('Math.round(document.querySelector(".split").getBoundingClientRect().top - 10)');
    await chrome.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 600, y: 250, deltaX: 0, deltaY: toPanes });
    await sleep(800);
    const view = await js('(() => { const s = document.querySelector(".split").getBoundingClientRect(); return { header: Math.round(document.querySelector("#app > .top").getBoundingClientRect().bottom), top: Math.round(s.top), bottom: Math.round(s.bottom), editor: Math.round(document.querySelector(".cm-editor").getBoundingClientRect().height), h: innerHeight }; })()');
    expect(view.header <= 0 && view.top >= 0 && view.top <= 24 && view.bottom <= view.h + 1, `the panes fill the screen after scrolling: ${JSON.stringify(view)}`);
    expect(view.editor > 500, `the code is tall: ${JSON.stringify(view)}`); // it was about 170 px when the panes stopped at the bottom of the first screen
    expect(await runOnScreen(), 'Run is on screen after scrolling');
    await shot('play-ipad-scrolled', { window: true });
    // free scrolling: a position in between stays where it was put
    await js('scrollTo(0, 150)');
    await sleep(500);
    expect((await js('Math.round(scrollY)')) === 150, `stays at 150: ${await js('scrollY')}`);
    // typing at the bottom from the top of the page: the line being typed stays above the Run bar
    await js('scrollTo(0, 0)');
    await js('document.querySelector(".cm-content").focus()');
    await press('End', 'End', 35);
    for (let i = 0; i < 12; i++) {
      await press('Enter', 'Enter', 13);
      await chrome.send('Input.insertText', { text: `x = ${i}` });
    }
    await sleep(300);
    const hidden = await js('(() => { const c = document.querySelector(".cm-cursor, .cm-cursorLayer .cm-cursor"); const r = (c || document.querySelector(".cm-activeLine")).getBoundingClientRect(); const bar = document.querySelector(".work-code .runbar").getBoundingClientRect(); return r.bottom > bar.top + 2 && r.top < bar.bottom; })()');
    expect(!hidden, 'the line being typed is not under the Run bar');
    await js('scrollTo(0, 0)');
    const hit = await js('(() => { const b = document.querySelector(".gutter").getBoundingClientRect(), y = b.y + 200; return [-9, 9].every(d => document.elementFromPoint(b.x + b.width / 2 + d, y)?.closest(".gutter")); })()');
    expect(hit, 'a finger a little to either side of the divider still gets it');
    const before = await ratio();
    p = await gutterAt();
    await chrome.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] });
    for (const x of [p.x + 60, p.x + 120, p.x + 160]) await chrome.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: p.y }] });
    await chrome.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const after = await ratio();
    expect(after > before + 8, `a finger drags it (${before}% → ${after}%)`);
    await shot('play-ipad-dragged');
    // an error under the output: the output box makes room for it rather than covering it
    await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
    await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await go('#/play', setPlay('for i in range(80):\n    print(i)\nprint(1 + "a")'));
    await pyReady();
    await js('document.querySelector(".work-code .runbar .primary").click()');
    await waitFor('document.querySelector(".work-out .error-panel, .work-out .error")', 15000, 'the error shows');
    const overlap = await js('(() => { const c = document.querySelector(".work-out .console").getBoundingClientRect(), e = document.querySelector(".work-out .error-panel, .work-out .error").getBoundingClientRect(); return c.bottom - e.top; })()');
    expect(overlap <= 1, `the output doesn't cover the error (${overlap}px)`);
    await shot('play-error-1366');
  } finally {
    await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: false }).catch(() => {});
    await chrome.send('Emulation.clearDeviceMetricsOverride');
    await js('localStorage.removeItem("jcode.layout.play"); document.body.classList.remove("focus-mode")').catch(() => {});
  }
});

await step('problem layout: full width with a divider on a big screen', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  try {
    await open('#/p/ps-two-pointers-01', 'document.querySelector(".problem-split.side .gutter")');
    const w = await js('document.querySelector(".problem-split").getBoundingClientRect().width');
    expect(w >= 1920 - 2 * 40, `the problem uses the window's width (${w}px)`);
    expect(await js('document.querySelector(".problem-right").getBoundingClientRect().left > document.querySelector(".problem-left").getBoundingClientRect().right'), 'statement left, code right');
    await shot('problem-wide');
  } finally {
    await chrome.send('Emulation.clearDeviceMetricsOverride');
  }
});

const choose = (label) =>
  js(`(() => { const b = [...document.querySelectorAll("button.choice")].find(b => b.querySelector("pre,code,span").innerText.trim() === ${JSON.stringify(label)}); if (!b) throw new Error("no choice " + ${JSON.stringify(label)}); b.click(); })()`);

/** Tap the middle of an element with a touch, as on an iPad. */
async function tap(sel) {
  const p = await js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) throw new Error(${JSON.stringify(`no ${sel}`)});
    el.scrollIntoView({ block: "center" }); const b = el.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`);
  await chrome.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
  await chrome.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(80);
}

await step('playground on a touch screen: symbol keys, smart quotes, undo/redo, indent, start over', async () => {
  await chrome.send('Emulation.setDeviceMetricsOverride', { width: 820, height: 1180, deviceScaleFactor: 1, mobile: true }); // an iPad
  await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  try {
    await go('#/play', setPlay(''));
    await pyReady();
    expect(await js('getComputedStyle(document.querySelector(".sym-keys")).display !== "none"'), 'symbol keys show on a touch screen');
    await tap('.cm-content');
    await chrome.send('Input.insertText', { text: 'print' });
    await tap('.sym[aria-label="("]');
    // What an iPad's smart punctuation types, sent back to back like a fast keyboard (once froze the editor).
    for (const text of ['“', 'h', 'i', '”']) await chrome.send('Input.insertText', { text });
    await tap('.sym[aria-label=")"]');
    await docSoon((d) => d === 'print("hi")', `typed code`);
    expect(await js('document.activeElement?.classList.contains("cm-content")'), 'the symbol keys keep the keyboard open');
    await tap('.tool[aria-label="Undo"]');
    await docSoon((d) => d !== 'print("hi")', 'Undo changed the code');
    await tap('.tool[aria-label="Redo"]');
    await docSoon((d) => d === 'print("hi")', `Redo`);
    await tap('.tool[aria-label="Indent"]');
    await docSoon((d) => d === '    print("hi")', `Indent`);
    await tap('.tool[aria-label="Unindent"]');
    await docSoon((d) => d === 'print("hi")', 'Unindent');
    await click('Start over');
    await waitFor('document.querySelector(".console .note")?.innerText.includes("Undo")', 5000, 'the start-over note');
    await docSoon((d) => d.startsWith('name = input('), 'Start over brought back the example');
    await tap('.tool[aria-label="Undo"]');
    await docSoon((d) => d === 'print("hi")', 'Undo after Start over gets the code back');
    await click('Run');
    await waitFor('document.querySelector(".console").innerText.includes("hi")', 15000, 'output');
    await shot('touch-editing');
  } finally {
    await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await chrome.send('Emulation.clearDeviceMetricsOverride');
  }
});

await step('home and learn: a short home page, section tabs, the skill map one unit at a time', async () => {
  await go('', 'localStorage.clear()');
  await waitFor('document.querySelector(".section-tiles")', 10000, 'section tiles');
  expect((await text('.continue')).includes('Start'), await text('.continue'));
  expect((await js('document.querySelector(".sections .tab.active")?.dataset.section')) === 'home', 'the Home tab is highlighted');
  const tiles = await text('.section-tiles');
  expect(tiles.includes('Learn') && tiles.includes('Problems') && tiles.includes('Playground') && /0 of \d+ solved/.test(tiles), tiles);
  const height = await js('document.body.scrollHeight');
  expect(height < 1800, `the home page fits about two screens (${height}px)`);
  await shot('home');
  await js('document.querySelector(\'.sections .tab[data-section="learn"]\').click()');
  await waitFor('document.querySelector(".unit-nav .unit-list a.active")', 10000, 'the Learn page');
  const units = await text('.unit-list');
  expect(units.includes('Variables and types') && units.includes('Functions') && !units.includes('Problem solving'), units);
  expect((await js('document.querySelector(".unit-list a.active").dataset.unit')) === 'u1-first-programs', 'opens the unit to work on');
  await js('document.querySelector(\'.unit-list a[data-unit="u2-types"]\').click()');
  await waitFor('document.querySelector(\'.unit-main .unit[data-unit="u2-types"]\')', 5000, 'another unit');
  expect((await text('.unit-main')).includes('Quotes make text'), await text('.unit-main'));
  const dots = await js('document.querySelectorAll(".unit-main .dot").length');
  expect(dots >= 10, `${dots} challenge dots in the unit`);
  expect((await js('document.querySelector(".sections .tab.active")?.dataset.section')) === 'learn', 'the Learn tab is highlighted');
  await shot('learn');
});

await step('type detective: a wrong answer gets coaching, the right one is checked by Python', async () => {
  await go('#/c/types-quotes-01', 'localStorage.clear()');
  await pyReady();
  await choose('int');
  await waitFor('document.querySelector(".choice.wrong")');
  const coach = await text('.coach');
  expect(coach.includes('Quotes turn anything into text'), coach);
  await click('Get a hint');
  expect((await text('.hints')).includes('Hint 1'), await text('.hints'));
  await choose('str');
  await waitFor('document.querySelector(".solved")');
  const solved = await text('.solved');
  expect(solved.includes("'5'") && solved.includes('str') && solved.includes('Next challenge'), solved);
  await shot('detective-solved');
});

await step('predict: choosing the output', async () => {
  await go('#/c/types-quotes-02');
  await pyReady();
  await choose('name\nMia');
  await waitFor('document.querySelector(".solved")');
  expect((await text('.solved .really')).includes('Mia'), await text('.solved'));
});

await step('fix the bug: the starter fails with coaching, the fix passes', async () => {
  await go('#/c/types-quotes-04');
  await pyReady();
  await click('Check my answer');
  await waitFor('document.querySelector(".results")');
  const r = await text('.results');
  expect(r.includes('0 of 3') && r.includes('Hello name') && r.includes('Hidden test 3'), r);
  expect((await text('.coach')).includes('Without quotes'), await text('.coach'));
  await shot('fix-fail');
  await go('#/c/types-quotes-04', setCode('types-quotes-04', 'name = input("What\'s your name? ")\nprint("Hello", name)\n'));
  await pyReady();
  await click('Check my answer');
  await waitFor('document.querySelector(".solved")');
  await shot('fix-pass');
});

await step('write a function: returning text instead of a number is caught and coached', async () => {
  await go('#/try/demo-double-it', setCode('func-return-01', 'def double(n):\n    return str(n * 2)\n\nprint(double(5))\n'));
  await pyReady();
  await click('Check my answer');
  await waitFor('document.querySelector(".results")');
  const r = await text('.results');
  expect(r.includes("'10'") && r.includes('str') && r.includes('0 of 4'), r);
  expect((await text('.coach')).includes('looks like a number'), await text('.coach'));
});

await step('progress: solved challenges show on the skill map', async () => {
  await go('');
  await waitFor('document.querySelector(".continue")', 10000, 'home');
  expect((await text('.continue')).includes('3 of'), await text('.continue'));
  await open('#/learn/u2-types', 'document.querySelector(".unit-main .kp")');
  const solved = await js('document.querySelectorAll(".unit-main .dot.solved, .unit-main .dot.first").length');
  expect(solved === 3, `${solved} solved dots`);
});

if (dataDir) {
  const admin = (...args) =>
    execFileSync(process.execPath, ['scripts/admin.mjs', ...args], { cwd: path.join(here, '..'), env: { ...process.env, JCODE_DATA: dataDir, JCODE_URL: base }, encoding: 'utf8' });

  await step('accounts: the setup link creates the parent account', async () => {
    const link = admin('setup').match(/https?:\S+/)[0];
    expect(link.startsWith(base) && link.includes('#/invite/'), link);
    await navigate(link);
    await waitFor('document.querySelector("input[name=family_name]")', 15000, 'invite form');
    await fill('input[name=family_name]', 'Test family');
    await fill('input[name=name]', 'Dad');
    await fill('input[name=username]', 'testdad');
    await fill('input[name=password]', 'e2e-password-1');
    await fill('input[name=password2]', 'e2e-password-1');
    await submit('form.form');
    await waitFor('location.hash === "#/family" && document.querySelector(".page-title")?.innerText.includes("Test family")', 15000, 'family page');
    expect((await text('header')).includes('Dad'), await text('header'));
    // the link works once
    await navigate(link);
    await waitFor('document.querySelector(".notice.warn")', 15000, 'used link refused');
  });

  await step('family: add a child and turn on kid sign-in for this computer', async () => {
    await open('#/family', 'document.querySelector(".page-title")');
    await click('Add a child');
    await fill('form.form input[name=name]', 'Kiddo');
    await fill('form.form input[name=pin]', '2468');
    await fill('form.form select[name=grade]', '5');
    await submit('form.form');
    await waitFor('document.querySelector(".card.learner")', 10000, 'learner card');
    expect((await text('.learners')).includes('Kiddo'), await text('.learners'));
    await js('document.querySelector("#trust-device").click()');
    await waitFor('document.querySelector("#trust-device").checked');
    expect(!(await js('!!document.querySelector("#admin-families, #mail-admin-link")')), 'no admin settings on the Family page');
    expect(await js('!!document.querySelector("#site-admin-link")'), 'the admin sees a Site admin link');
    await shot('family');
  });

  await step('AI settings: the admin picks a provider (the mock one here) and sees the budget', async () => {
    await open('#/admin/ai', 'document.querySelector("#sudo-password")');
    expect((await text('main')).includes("Confirm it's you"), await text('main'));
    await shot('confirm');
    await confirmIt('e2e-password-1');
    await waitFor('document.querySelector("fieldset.provider select")', 10000, 'AI settings');
    const page = await text('main');
    expect(page.includes('claude-opus-5-5') || (await js('document.querySelector("fieldset.provider input").value')) === 'claude-opus-5-5', 'Claude Opus 5.5 is the default');
    expect(page.includes('$10'), page.slice(0, 400));
    await fill('fieldset.provider select', 'mock');
    // the paid AI for every family here (the default is families with a Site plan only)
    await js('document.querySelector("input[name=cloud_for][value=all]").click()');
    expect(await js('!!document.querySelector("#ai-families [data-family]")'), 'the families table');
    await submit('form.form.wide');
    await waitFor('document.querySelector("form.form.wide .ok")', 10000, 'saved');
    expect((await text('.meter')).includes('Coach is on'), await text('.meter'));
    await shot('ai-settings');
  });

  await step('AI through SSH: the admin picks SSH for the second AI, makes jcode\'s key and gets the setup script', async () => {
    await js(`(() => { const s = document.querySelectorAll("fieldset.provider select")[1]; s.value = "openai"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    await waitFor('document.querySelector("input[name=via-fallback][value=ssh]")', 10000, 'the SSH choice');
    await js('document.querySelector("input[name=via-fallback][value=ssh]").click()');
    await waitFor('document.querySelector("#ssh-host-fallback")', 10000, 'SSH fields');
    await fill('#ssh-host-fallback', '10.0.0.7');
    await fill('#ssh-user-fallback', 'llm');
    if (await js('!!document.querySelector("#ssh-makekey-fallback")')) await js('document.querySelector("#ssh-makekey-fallback").click()');
    await waitFor('document.querySelector("#ssh-script-fallback")?.innerText.includes("permitopen")', 15000, 'the setup script');
    const script = await text('#ssh-script-fallback');
    expect(script.includes("TARGET='127.0.0.1:11434'") && script.includes('ssh-ed25519 '), script.slice(0, 300)); // from the address typed before (Ollama's)
    await js('document.querySelector("#ssh-script-fallback").scrollIntoView({ block: "center" })');
    await shot('ai-ssh');
    // not saved: the second AI stays as it was
    await chrome.send('Page.reload');
    await waitFor('document.querySelector("fieldset.provider select")', 10000, 'AI settings again');
  });

  await step('kid sign-in: avatar and PIN; a wrong PIN is refused; guest progress is offered for import', async () => {
    await click('Sign out');
    await waitFor('location.hash === "#/login" && document.querySelector(".avatar-pick")', 10000, 'kid picker');
    // one guest attempt in this browser from before sign-in
    await js(`localStorage.setItem("jcode.progress.v1", JSON.stringify({ log: [{ id: "types-quotes-01", o: "solved", tags: [], h: 0, at: Date.now() }] }))`);
    await chrome.send('Page.reload');
    await waitFor('document.querySelector(".avatar-pick")', 10000, 'kid picker after reload');
    await js('document.querySelector(".avatar-pick").click()');
    await waitFor('document.querySelector(".pinpad")');
    const key = (d) => js(`[...document.querySelectorAll(".keys button")].find((b) => b.innerText === "${d}").click()`);
    for (const d of '1111') await key(d);
    await js('document.querySelector(".keys button[type=submit]").click()');
    await waitFor('document.querySelector(".pinpad .bad")', 10000, 'wrong PIN message');
    for (const d of '2468') await key(d);
    await js('document.querySelector(".keys button[type=submit]").click()');
    await waitFor('document.querySelector(".hello")', 10000, 'kid home');
    expect((await text('.hello')).includes('Kiddo'), await text('.hello'));
    await waitFor('document.querySelector(".notice")?.innerText.includes("1 attempts")', 10000, 'import offer');
    await click('Yes, add them');
    await waitFor('document.querySelector(".notice.ok")', 10000, 'imported');
    await open('#/learn/u2-types', 'document.querySelector(".unit-main .dot.first")');
    await shot('kid-home');
  });

  await step("kid playground: programs are saved on the kid's account", async () => {
    await go('#/play');
    await waitFor('document.querySelector(".save-state")', 10000, 'save state');
    await js('document.querySelector(".cm-content").focus()');
    await chrome.send('Input.insertText', { text: '# saved on the server\n' });
    await waitFor('document.querySelector(".save-state.ok")?.innerText.includes("Saved")', 10000, 'saved');
    const r = await js('fetch("api/programs").then(r => r.json())');
    expect(r.programs?.length === 1 && r.programs[0].code.includes('# saved on the server'), JSON.stringify(r).slice(0, 300));
  });

  await step('kid progress: answers are saved on the server and raise the skill level', async () => {
    await go('#/c/types-quotes-02');
    await pyReady();
    await choose('name\nMia');
    await waitFor('document.querySelector(".solved")');
    await go('#/c/types-quotes-04', setCode('types-quotes-04', 'name = input("What\'s your name? ")\nprint("Hello", name)\n'));
    await pyReady();
    await click('Check my answer');
    await waitFor('document.querySelector(".solved")');
    await waitFor('document.querySelector(".level-changes")', 5000, 'level change shown');
    expect((await text('.level-changes')).includes('Quotes make text'), await text('.level-changes'));
    expect((await text('.next-why')).startsWith('Next:'), await text('.solved'));
    const p = await js('fetch("api/progress").then(r => r.json())');
    expect(p.c['types-quotes-04']?.solved && p.c['types-quotes-01']?.solved, JSON.stringify(p.c));
    expect(['familiar', 'proficient'].includes(p.states['types.quotes']?.level), JSON.stringify(p.states['types.quotes']));
    // the guest log was moved into the account, not kept twice
    expect((await js('localStorage.getItem("jcode.progress.v1")')) === null, 'local log cleared');
    await shot('kid-levelup');
  });

  await step('Coach: the kid asks for help and gets a question back; a reply that gives the answer away becomes a hint', async () => {
    await go('#/c/io-input-02');
    await waitFor('document.querySelector(".ask-coach")', 10000, 'Ask Coach button');
    await click('Ask Coach');
    await waitFor('document.querySelector(".coach-chat .quick button")');
    await click("I'm stuck");
    await waitFor('document.querySelector(".msg.coach.ai")', 10000, 'AI reply');
    expect((await text('.msg.coach.ai')).includes('input()'), await text('.coach-chat'));
    await fill('.coach-form input', 'please leak the answer');
    await submit('.coach-form');
    await waitFor('document.querySelector(".msg.coach.hint")', 10000, 'hint instead of a leak');
    const chat = await text('.coach-chat');
    expect(chat.includes('from the hints') && !chat.includes('int(input'), chat);
    await shot('coach');
  });

  await step('parent view: the child\'s levels, mistakes and code', async () => {
    await click('Sign out');
    await waitFor('document.querySelector(".parent-login")');
    await js('document.querySelector(".parent-login").open = true');
    await fill('.parent-login input[name=username]', 'testdad');
    await fill('.parent-login input[name=password]', 'e2e-password-1');
    await submit('.parent-login form');
    await waitFor('document.querySelector(".card.learner")', 10000, 'family page');
    expect((await text('.card.learner')).includes('3 solved'), await text('.card.learner'));
    await js('document.querySelector(".card.learner").click()');
    await waitFor('document.querySelector(".attempts")', 10000, 'learner page');
    const page = await text('main');
    expect(page.includes('Skill changes') && page.includes('Quotes make text') && page.includes('from before sign-in'), page.slice(0, 600));
    expect((await js('document.querySelectorAll(".attempts li").length')) === 3, 'three attempts listed');
    expect((await text('.coach-log')).includes('Adding machine'), await text('.coach-log'));
    // the Challenges card: how many are solved, each challenge tried, and one opened with its tries and feedback
    expect((await js('document.querySelector("#challenges .tile .value").innerText.trim()')) === '3', await text('#challenges'));
    expect((await js('document.querySelectorAll("#challenges .kc-row").length')) >= 3, 'challenges tried are listed');
    await js('document.querySelector("#challenges .kc-row details").open = true');
    await waitFor('document.querySelector("#challenges .kc-tries li")', 10000, 'the tries of one challenge');
    await js('[...document.querySelectorAll("#challenges .chip")].find((b) => b.innerText.startsWith("Solved")).click()');
    expect((await js('[...document.querySelectorAll("#challenges .kc-row")].every((r) => r.classList.contains("kc-solved"))')), 'the Solved filter');
    await js('[...document.querySelectorAll("#challenges .chip")][0].click()');
    await js('document.querySelector("#challenges").scrollIntoView()');
    await shot('parent-challenges');
    // the dashboard: starting point, unit progress, activity today, and the Khan unit set from the edit form
    expect((await text('.start-point')).includes("hasn't done the warm-up"), await text('.start-point'));
    expect((await js('document.querySelectorAll(".unit-progress li").length')) >= 5, 'unit progress rows');
    expect(await js('!!document.querySelector(".activity svg.bars path")'), 'activity bars for today');
    await click('Edit');
    await waitFor('document.querySelector("select[name=khan_unit]")');
    await fill('select[name=khan_unit]', '4');
    await submit('form.form');
    await waitFor('document.querySelector(".start-point") && document.querySelector(".start-point").innerText.includes("unit 4")', 10000, 'Khan unit saved');
    expect((await text('.levels-log')).includes('from the Khan Academy unit'), await text('.levels-log'));
    expect(/\d+ skills/.test(await text('.levels-log')), 'the Khan unit\'s skills are grouped into one line');
    // the weekly summary: this week's numbers, and an AI note written on request (the mock provider here)
    await waitFor('document.querySelector("#week .tiles")', 10000, 'weekly summary');
    const week = await text('#week');
    expect(week.includes('This week') && week.includes('days practiced') && week.includes('Moved up'), week.slice(0, 400));
    await js('document.querySelector("#week-ai").click()');
    await waitFor('document.querySelector("#week .ai-note")', 15000, 'AI note');
    expect((await text('#week .ai-note')).includes('Your child'), await text('#week .ai-note'));
    await js('document.querySelector("#week").scrollIntoView()');
    await shot('parent-view');
    await click('Sign out');
    await waitFor('location.hash === "#/login"');
  });

  await step("family AI: a parent picks an AI on their own computer; the kid's Coach asks it through the browser", async () => {
    // a pretend home AI on this computer: OpenAI-compatible, and it allows this site (CORS), like Ollama with OLLAMA_ORIGINS
    let hits = 0;
    const homeAi = http.createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', 'content-type');
      if (req.method === 'OPTIONS') return res.end();
      let body = '';
      req.on('data', (d) => (body += d));
      req.on('end', () => {
        hits++;
        const asked = JSON.parse(body || '{}');
        const leak = JSON.stringify(asked).includes('reference_solution');
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ model: 'home-test', choices: [{ message: { content: leak ? 'LEAKED' : 'The home AI asks: what type does `input()` give you?' } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }));
      });
    });
    await new Promise((r) => homeAi.listen(0, '127.0.0.1', r));
    try {
      await waitFor('document.querySelector(".parent-login")', 10000, 'sign-in page');
      await js('document.querySelector(".parent-login").open = true');
      await fill('.parent-login input[name=username]', 'testdad');
      await fill('.parent-login input[name=password]', 'e2e-password-1');
      await submit('.parent-login form');
      await waitFor('document.querySelector("#family-ai-now")', 10000, 'AI tutor card');
      await js('document.querySelector("#family-ai-change").click()');
      await waitFor('document.querySelector("#family-ai #sudo-password") || document.querySelector("#family-ai-form")', 10000, 'confirm or form');
      if (await js('!!document.querySelector("#family-ai #sudo-password")')) await confirmIt('e2e-password-1');
      await waitFor('document.querySelector("#family-ai-form")', 10000, 'AI tutor form');
      await js('document.querySelector("input[name=fai-mode][value=home]").click()');
      await waitFor('document.querySelector("#fai-home-url")');
      await fill('#fai-home-url', `http://127.0.0.1:${homeAi.address().port}/v1`);
      await fill('#fai-home-model', 'home-test');
      await click('Test from this computer');
      await waitFor('document.querySelector("#family-ai-form .ok")?.innerText.includes("home-test")', 10000, 'home AI test');
      await submit('#family-ai-form');
      await waitFor('document.querySelector("#family-ai-now")?.innerText.includes("home AI")', 10000, 'saved');
      await js('document.querySelector("#family-ai").scrollIntoView()');
      await shot('family-ai');
      await click('Sign out');
      await waitFor('document.querySelector(".avatar-pick")', 10000, 'kid picker');
      await js('document.querySelector(".avatar-pick").click()');
      await waitFor('document.querySelector(".pinpad")');
      const key = (d) => js(`[...document.querySelectorAll(".keys button")].find((b) => b.innerText === "${d}").click()`);
      for (const d of '2468') await key(d);
      await js('document.querySelector(".keys button[type=submit]").click()');
      await waitFor('location.hash !== "#/login"', 10000, 'signed in');
      await open('#/c/io-input-02', 'document.querySelector(".ask-coach, .coach-chat .quick button")');
      if (await js('!!document.querySelector(".ask-coach")')) await click('Ask Coach');
      await waitFor('document.querySelector(".coach-chat .quick button")');
      const before = await js('document.querySelectorAll(".msg.coach.ai").length');
      await click("I'm stuck");
      await waitFor(`document.querySelectorAll(".msg.coach.ai").length > ${before}`, 15000, 'the home AI reply');
      const last = await js('[...document.querySelectorAll(".msg.coach.ai")].at(-1).innerText');
      expect(last.includes('The home AI asks'), last);
      expect(hits >= 2, `the browser asked the home AI (${hits} requests)`);
      await shot('coach-home');
      await click('Sign out');
      await waitFor('location.hash === "#/login"');
    } finally {
      homeAi.close();
    }
  });

  await step('weekly email: the admin sets up email, a parent confirms their address and gets the summary', async () => {
    // test mode (JCODE_MAIL_MOCK): emails are written to $JCODE_DATA/outbox instead of being sent
    const outbox = () => {
      const dir = path.join(dataDir, 'outbox');
      return fs.existsSync(dir) ? fs.readdirSync(dir).sort().map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))) : [];
    };
    await js('document.querySelector(".parent-login").open = true');
    await fill('.parent-login input[name=username]', 'testdad');
    await fill('.parent-login input[name=password]', 'e2e-password-1');
    await submit('.parent-login form');
    await waitFor('document.querySelector("#email")', 10000, 'email card');
    expect((await text('#email')).includes("isn't set up"), await text('#email'));
    await open('#/admin/mail', 'document.querySelector("#sudo-password")');
    await confirmIt('e2e-password-1');
    await waitFor('document.querySelector("#mail-form")', 10000, 'mail settings');
    expect((await text('main')).includes('Test mode'), 'mock mode is shown');
    await js('document.querySelector("#mail-enabled").click()');
    await fill('#mail-host', 'smtp.example.com');
    await fill('#mail-from', 'jcode@example.com');
    await submit('#mail-form');
    await waitFor('document.querySelector("#mail-ready").innerText.includes("Ready")', 10000, 'mail ready');
    await fill('#mail-test-to', 'admin@example.com');
    await js('document.querySelector("#mail-test").click()');
    await waitFor('document.querySelector("#mail-test-result")', 10000, 'test result');
    expect((await text('#mail-test-result')).includes('Sent'), await text('#mail-test-result'));
    await shot('mail-settings');
    // "Sign in with Microsoft": a code to type, then the page notices the sign-in by itself (a pretend one here)
    await js('document.querySelector("input[name=mail-method][value=microsoft]").click()');
    await waitFor('document.querySelector("#ms-client-id")', 5000, 'Microsoft panel');
    expect((await text('#ms-panel')).includes('Allow public client flows'), 'setup steps are shown');
    expect(await js('!!document.querySelector("#ms-panel a[href=\'#/help/mail-microsoft\']")'), 'a link to the full guide');
    expect(!(await js('!!document.querySelector("#mail-host")')), 'no SMTP fields while choosing Microsoft');
    await fill('#ms-client-id', '11111111-2222-3333-4444-555555555555');
    await js('document.querySelector("#ms-signin").click()');
    await waitFor('document.querySelector("#ms-code")?.innerText.includes("MOCK1234")', 10000, 'the code to type');
    await waitFor('document.querySelector("#mail-signed-in")?.innerText.includes("jcode.test@outlook.com")', 10000, 'signed in');
    expect((await text('#mail-from-used')) === 'jcode.test@outlook.com', 'sends as the signed-in account');
    await js('document.querySelector("#mail-test").click()');
    await waitFor('document.querySelector("#mail-test-result")?.innerText.includes("Sent")', 10000, 'test through Microsoft');
    expect(outbox().at(-1).via === 'microsoft', JSON.stringify(outbox().at(-1)).slice(0, 200));
    await shot('mail-signin-microsoft');
    await js('document.querySelector("#mail-signout").click()');
    await waitFor('document.querySelector("#mail-signin-msg")?.innerText.includes("Signed out")', 10000, 'signed out');
    // "Sign in with Google": off to Google's page and back (straight back here)
    await js('document.querySelector("input[name=mail-method][value=google]").click()');
    await waitFor('document.querySelector("#g-client-id")', 5000, 'Google panel');
    expect((await text('#g-callback')).endsWith('/api/mail/oauth/callback'), await text('#g-callback'));
    await fill('#g-client-id', '1234567890-abc.apps.googleusercontent.com');
    await fill('#g-secret', 'e2e-google-secret');
    await js('document.querySelector("#g-signin").click()');
    await waitFor('document.querySelector("#mail-signin-msg")?.innerText.includes("Signed in with Google")', 15000, 'back from Google');
    expect((await text('#mail-signed-in')).includes('jcode.test@gmail.com'), await text('#mail-signed-in'));
    expect(!(await js('location.hash')).includes('signin='), 'the address is tidied');
    await js('document.querySelector("#mail-signout").click()');
    await waitFor('document.querySelector("#mail-signin-msg")?.innerText.includes("Signed out")', 10000, 'signed out again');
    await waitFor('document.querySelector("#mail-ready")?.innerText.includes("Ready")', 10000, 'back on the saved password settings');
    // the parent's card: address, weekly on, save → a confirmation link
    await open('#/family', 'document.querySelector("#email-address")');
    await fill('#email-address', 'dad@example.com');
    await waitFor('document.querySelector("#email-password")', 5000, 'password field for a new address');
    await fill('#email-password', 'e2e-password-1');
    await js('document.querySelector("#email-weekly").click()');
    await submit('#email form');
    await waitFor('document.querySelector("#email p.ok")', 10000, 'confirmation sent');
    expect((await text('#email')).includes('confirmation link'), await text('#email'));
    const confirm = outbox().at(-1);
    expect(confirm.to === 'dad@example.com', JSON.stringify(confirm).slice(0, 200));
    const link = confirm.text.match(/https?:\S+#\/email\/confirm\/[\w-]+/)[0];
    expect(link.startsWith(base), link);
    await navigate(link);
    await waitFor('document.querySelector("#email-confirm .ok")', 10000, 'confirmed');
    expect((await text('#email-confirm')).includes('dad@example.com'), await text('#email-confirm'));
    await open('#/family', 'document.querySelector("#email-send-now")');
    expect((await text('#email')).includes('Confirmed'), await text('#email'));
    await js('document.querySelector("#email-send-now").click()');
    await waitFor('document.querySelector("#email p.ok")?.innerText.includes("Sent to")', 15000, 'sent now');
    const weekly = outbox().at(-1);
    expect(weekly.subject.includes('Kiddo') && weekly.html.includes('Kiddo'), weekly.subject);
    await js('document.querySelector("#email").scrollIntoView()');
    await shot('email-card');
    // the stop link in the email
    const off = weekly.text.match(/https?:\S+#\/email\/off\/[\w-]+/)[0];
    await navigate(off);
    await waitFor('document.querySelector("#email-off button")', 10000, 'stop page');
    await js('document.querySelector("#email-off button").click()');
    await waitFor('document.querySelector("#email-off .ok")', 10000, 'stopped');
    await open('#/family', 'document.querySelector("#email-weekly")');
    expect(!(await js('document.querySelector("#email-weekly").checked')), 'weekly email is off');
    await click('Sign out');
    await waitFor('location.hash === "#/login"');
  });

  await step('forgot password: a link by email to the confirmed address; the admin can make reset links too', async () => {
    const outbox = () => {
      const dir = path.join(dataDir, 'outbox');
      return fs.existsSync(dir) ? fs.readdirSync(dir).sort().map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))) : [];
    };
    const login = await text('main');
    expect(login.includes('invite-only') && login.includes('new one on the Family page'), login.slice(0, 600));
    await js('document.querySelector(".parent-login").open = true');
    await js('document.querySelector("#forgot-link").click()');
    await waitFor('document.querySelector("#forgot input[name=login]")', 10000, 'forgot page');
    const n = outbox().length;
    await fill('#forgot input[name=login]', 'testdad');
    await submit('#forgot form');
    await waitFor('document.querySelector("#forgot p.ok")', 10000, 'sent message');
    expect((await text('#forgot')).includes('1 hour'), await text('#forgot'));
    await shot('forgot');
    for (let i = 0; i < 40 && outbox().length <= n; i++) await sleep(100);
    const mail = outbox().at(-1);
    expect(mail.to === 'dad@example.com' && mail.subject.includes('new password'), JSON.stringify(mail).slice(0, 200));
    const link = mail.text.match(/https?:\S+#\/invite\/[\w-]+/)[0];
    expect(link.startsWith(base), link);
    await navigate(link);
    await waitFor('document.querySelector("input[name=password2]")', 10000, 'new password form');
    expect((await text('main')).includes('testdad'), await text('main'));
    await fill('input[name=password]', 'e2e-password-2');
    await fill('input[name=password2]', 'e2e-password-2');
    await submit('main form');
    await waitFor('location.hash === "#/family"', 10000, 'signed in with the new password');
    // the admin's list of parent accounts, each with a reset link, on the Site admin page
    await js('document.querySelector("#site-admin-link").click()');
    await waitFor('location.hash === "#/admin" && document.querySelector("#mail-admin-link") && document.querySelector("#ai-admin-link")', 10000, 'site admin page');
    await waitFor('document.querySelector("#sudo-password")', 10000, 'confirm box');
    await confirmIt('e2e-password-2');
    await waitFor('document.querySelector("#admin-accounts [data-account=testdad] .reset-link")', 10000, 'accounts list');
    await js('document.querySelector("#admin-accounts [data-account=testdad] .reset-link").click()');
    await waitFor('document.querySelector("#reset-link code")', 10000, 'reset link');
    expect((await text('#reset-link')).includes('#/invite/'), await text('#reset-link'));
    await js('document.querySelector("#reset-link").scrollIntoView()');
    await shot('admin-reset');
    await click('Sign out');
    await waitFor('location.hash === "#/login"');
    // the old password no longer works; the new one does
    await js('document.querySelector(".parent-login").open = true');
    await fill('.parent-login input[name=username]', 'testdad');
    await fill('.parent-login input[name=password]', 'e2e-password-1');
    await submit('.parent-login form');
    await waitFor('document.querySelector(".parent-login p.bad")', 10000, 'old password refused');
    await fill('.parent-login input[name=password]', 'e2e-password-2');
    await submit('.parent-login form');
    await waitFor('location.hash === "#/family"', 10000, 'new password works');
    await click('Sign out');
    await waitFor('location.hash === "#/login"');
  });

  await step('site admin: an invited family has the same Family page and no Site admin', async () => {
    const link = admin('invite').match(/https?:\S+#\/invite\/\S+/)[0];
    await navigate(link);
    await waitFor('document.querySelector("input[name=family_name]")', 15000, 'invite form');
    await fill('input[name=family_name]', 'Other family');
    await fill('input[name=name]', 'Mom');
    await fill('input[name=username]', 'othermom');
    await fill('input[name=password]', 'e2e-password-3');
    await fill('input[name=password2]', 'e2e-password-3');
    await submit('form.form');
    await waitFor('location.hash === "#/family" && document.querySelector(".page-title")?.innerText.includes("Other family")', 15000, 'family page');
    expect(await js('!!document.querySelector("#trust-device")'), 'the same family settings');
    expect(!(await js('!!document.querySelector("#site-admin-link, #admin-families")')), 'no Site admin for a parent');
    await navigate(base + '#/admin');
    await waitFor('document.querySelector("main .notice.warn")', 10000, 'admins only');
    await navigate(base + '#/admin/mail');
    await waitFor('document.querySelector("main .notice.warn")', 10000, 'admins only');
    await click('Sign out');
    await waitFor('location.hash === "#/login"');
  });
}

await step('中文: the whole page switches language', async () => {
  await go('?lang=zh#/c/types-quotes-04', 'localStorage.clear()');
  await pyReady();
  const page = await text('body');
  expect(page.includes('你叫什么名字') && page.includes('检查答案') && page.includes('运行'), page.slice(0, 300));
  await click('检查答案');
  await waitFor('document.querySelector(".results")');
  expect((await text('.results')).includes('你好 name'), await text('.results'));
  await shot('zh');
});

// ---- M5: puzzles and the warm-up (after the account steps, so they don't change the counts checked there)
const content = JSON.parse(fs.readFileSync(path.join(here, '../public/content.json'), 'utf8'));
const solutions = JSON.parse(fs.readFileSync(path.join(here, '../build/solutions.json'), 'utf8'));
const en = (v) => (v && typeof v === 'object' && !Array.isArray(v) && 'en' in v ? v.en : v);
const firstOf = (type, extra = () => true) => Object.values(content.challenges).find((c) => c.type === type && !c.files && extra(c));

await step('parsons: an empty program fails; blocks in order (and indented) pass', async () => {
  const ch = firstOf('parsons', (c) => c.indent !== 'given' && en(solutions[c.id]).includes('    '));
  expect(ch, 'a parsons challenge with indentation');
  await go('?lang=en', 'localStorage.clear()');
  await chrome.send('Page.navigate', { url: 'about:blank' }); // a full load, not a same-page hash change
  await open(`?lang=en#/c/${ch.id}`, 'document.querySelector(".parsons .block")');
  await pyReady();
  await click('Check my answer');
  await waitFor('document.querySelector(".results")');
  const lines = en(solutions[ch.id]).split('\n').filter((l) => l.trim());
  for (const line of lines) {
    await js(`(() => { const b = [...document.querySelectorAll(".parsons .pool .block")].find(b => b.innerText.trim() === ${JSON.stringify(line.trim())}); if (!b) throw new Error("no block " + ${JSON.stringify(line.trim())}); b.click(); })()`);
  }
  // set each line's indentation with the ⇤ / ⇥ buttons
  for (const [i, line] of lines.entries()) {
    const want = Math.floor(line.match(/^ */)[0].length / 4);
    for (let k = 0; k < 4; k++) {
      const have = await js(`Math.round(parseFloat(document.querySelectorAll(".parsons .placed code")[${i}].style.paddingLeft || "0") / 2)`);
      if (have === want) break;
      const label = have < want ? 'Indent (move right)' : 'Move left';
      await js(`document.querySelectorAll(".parsons .placed")[${i}].querySelector('[aria-label="${label}"]').click()`);
    }
  }
  // Undo takes back the last change (a tablet has no Ctrl+Z), and Redo isn't needed: the change is made again
  const placed = await js('document.querySelectorAll(".parsons .placed").length');
  await js('document.querySelectorAll(".parsons .placed")[0].querySelector(\'[aria-label="Take out"]\').click()');
  await waitFor(`document.querySelectorAll(".parsons .placed").length === ${placed - 1}`, 3000, 'a block taken out');
  await js('document.querySelector(".puzzle-tools button").click()');
  await waitFor(`document.querySelectorAll(".parsons .placed").length === ${placed}`, 3000, 'Undo put it back');
  await shot('parsons');
  await click('Check my answer');
  await waitFor('document.querySelector(".solved")', 20000, 'solved');
});

await step('fill in the blanks: the blanks are typed inline and checked by the tests', async () => {
  const ch = firstOf('fill');
  expect(ch, 'a fill challenge');
  const template = en(ch.template);
  const parts = template.split(/(?<![A-Za-z0-9_])___(?![A-Za-z0-9_])/);
  const re = new RegExp('^' + parts.map((p) => p.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')).join('(.+?)') + '$', 's');
  const values = en(solutions[ch.id]).match(re).slice(1);
  await go('?lang=en', 'localStorage.clear()');
  await chrome.send('Page.navigate', { url: 'about:blank' }); // a full load, not a same-page hash change
  await open(`?lang=en#/c/${ch.id}`, 'document.querySelector(".fill-code input.blank")');
  await pyReady();
  for (const [i, v] of values.entries()) await fill(`.fill-code input.blank:nth-of-type(${i + 1})`, v);
  await shot('fill');
  await click('Check my answer');
  await waitFor('document.querySelector(".solved")', 20000, 'solved');
});

await step('warm-up: quick questions, “not learned yet”, finish early; the home page stops offering it', async () => {
  await go('?lang=en', 'localStorage.clear()');
  await waitFor('document.querySelector("#warmup-offer")', 10000, 'warm-up offer');
  await open('#/warmup', 'document.querySelector("#warmup-start")');
  await js('document.querySelector("#warmup-start").click()');
  await pyReady();
  for (let i = 0; i < 4; i++) {
    await waitFor('document.querySelector(".warmup.quest") && document.querySelector("#warmup-skip")', 15000, `quest ${i + 1}`);
    const picked = await js('(() => { const b = document.querySelector(".warmup .choice:not([disabled])"); if (b) { b.click(); return true; } return false; })()');
    if (picked) {
      await waitFor('document.querySelector("#warmup-next")', 15000, 'answered');
      if (i === 0) await shot('warmup-quest');
      await js('document.querySelector("#warmup-next").click()');
    } else await js('document.querySelector("#warmup-skip").click()');
    await sleep(300);
  }
  await js('document.querySelector("#warmup-finish").click()');
  await waitFor('document.querySelector("#warmup-done")', 15000, 'warm-up done');
  expect((await text('#warmup-done')).includes('Warm-up done'), await text('#warmup-done'));
  await shot('warmup-done');
  await open('#/', 'document.querySelector(".section-tiles")');
  expect(!(await js('!!document.querySelector("#warmup-offer")')), 'the offer is gone after the warm-up');
  const log = await js('JSON.parse(localStorage.getItem("jcode.progress.v1")).log');
  expect(log.some((e) => e.s === 'placement') && log.filter((e) => !e.s).length >= 1, JSON.stringify(log).slice(0, 300));
});

await step('reviews: a skill mastered weeks ago comes back for review on the home page', async () => {
  const kp = 'var.reassign';
  const kpIds = content.units.flatMap((u) => u.kps).find((k) => k.id === kp).challenges;
  const code = kpIds.filter((id) => ['fix_bug', 'write_function', 'write_program'].includes(content.challenges[id].type));
  const t0 = Date.now() - 30 * 86400000;
  // everything solved a month ago, a code challenge again 4 days later (Mastered): its first review is long due
  const log = [...kpIds.map((id, i) => ({ id, o: 'solved', tags: [], h: 0, at: t0 + i * 60000 })), { id: code[0], o: 'solved', tags: [], h: 0, at: t0 + 4 * 86400000 }];
  await go('?lang=en', `localStorage.clear(); localStorage.setItem("jcode.progress.v1", ${JSON.stringify(JSON.stringify({ log }))})`);
  await waitFor('document.querySelector("#reviews")', 10000, 'reviews card');
  const card = await text('#reviews');
  expect(card.includes('Time to review (1)') && card.includes('Changing a variable'), card);
  await open('#/learn/u2-types', `document.querySelector('.unit-main [data-kp="${kp}"]')`);
  expect(await js(`!!document.querySelector('.unit-main [data-kp="${kp}"] .due-mark')`), 'the skill map marks it');
  await open('#/', 'document.querySelector("#reviews")');
  await shot('reviews');
  await js('document.querySelector("#reviews a.button").click()');
  await waitFor('location.hash.startsWith("#/c/var-reassign")', 10000, 'opens a review challenge');
});

const problemIds = content.units.filter((u) => u.track === 'problems').flatMap((u) => u.kps.flatMap((k) => k.challenges));
const rowCount = () => js('document.querySelectorAll(".problem-list li").length');

await step('problems: the list filters by difficulty, topic, status and words; "pick one for me" opens a problem', async () => {
  await go('#/problems', 'localStorage.clear(); sessionStorage.clear()');
  expect((await js('document.querySelector(".sections .tab.active")?.dataset.section')) === 'problems', 'the Problems tab is highlighted');
  expect((await rowCount()) === problemIds.length && problemIds.length >= 40, `${await rowCount()} rows for ${problemIds.length} problems`);
  const easy = problemIds.filter((id) => content.challenges[id].difficulty <= 2).length;
  await js('document.querySelector(".prob-stats button.stat.easy").click()');
  await waitFor(`document.querySelectorAll(".problem-list li").length === ${easy}`, 3000, 'only the easy ones');
  expect((await text('.problem-list .diff')).split('\n').every((d) => d === 'Easy'), await text('.problem-list .diff'));
  await js('document.querySelector(\'.topic-chips [data-topic="ps.two_pointers"]\').click()');
  await waitFor('document.querySelectorAll(".problem-list li").length === 1', 3000, 'easy two-pointer problems');
  await click('Clear filters');
  await waitFor(`document.querySelectorAll(".problem-list li").length === ${problemIds.length}`, 3000, 'all again');
  await fill('.prob-search', 'treasure');
  await waitFor('document.querySelectorAll(".problem-list li").length === 1', 3000, 'search');
  expect((await text('.problem-list')).includes('Treasure Lock'), await text('.problem-list'));
  await fill('.prob-search', '');
  await shot('problems');
  await js('document.querySelector("#pick-problem").click()');
  await waitFor('location.hash.startsWith("#/p/") && document.querySelector(".problem-split .cm-content")', 10000, 'a problem opens');
});

await step('a problem: examples, Run (not an attempt) and Submit with coaching; solving unlocks how to think', async () => {
  const id = 'ps-number-puzzles-01';
  const printed = 'def digit_sum(n):\n    total = 0\n    while n > 0:\n        total = total + n % 10\n        n = n // 10\n    print(total)\n';
  await go(`#/p/${id}`, `localStorage.clear(); ${setCode(id, printed)}`);
  await pyReady();
  const ex = await text('.example');
  expect((await js('document.querySelectorAll(".example").length')) === 2 && ex.includes('digit_sum(123)') && ex.includes('6'), ex);
  await click('Run examples');
  await waitFor('document.querySelector(".problem-out .results")', 15000, 'example results');
  const res = await text('.problem-out .results');
  expect(res.includes('0 of 2') && res.includes('Example 1'), res);
  await waitFor('document.querySelector(".problem-out .coach")?.innerText.includes("return")', 5000, 'coaching right away');
  expect(!(await js('localStorage.getItem("jcode.progress.v1")')), 'trying the examples is not an attempt');
  await click('Submit');
  await waitFor('document.querySelector(".problem-out .results h3")?.innerText.includes("of 5")', 15000, 'all the tests');
  expect((await js('JSON.parse(localStorage.getItem("jcode.progress.v1")).log.length')) === 1, 'Submit is an attempt');
  expect((await text('.ptabs')).includes('🔒'), 'how to think is locked');
  await go(`#/p/${id}`, setCode(id, printed.replace('print(total)', 'return total')));
  await pyReady();
  await click('Submit');
  await waitFor('document.querySelector(".problem-out .solved")', 15000, 'solved');
  await waitFor('document.querySelector(".ptabs button.on")?.innerText.includes("How to think")', 3000, 'how to think opens');
  expect((await text('.approach')).length > 40, await text('.approach'));
  expect(await js('document.querySelector("#next")?.getAttribute("href")?.startsWith("#/p/")'), 'next problem');
  await shot('problem-solved');
  await open('#/problems', `document.querySelector('.problem-list li[data-id="${id}"]')`);
  expect((await js(`document.querySelector('.problem-list li[data-id="${id}"]').dataset.status`)) === 'solved', 'solved in the list');
  expect((await text('.prob-stats .total')).includes('1'), await text('.prob-stats .total'));
});

await step('small screens: the tabs fit a phone; a problem stacks its statement above the code on an iPad', async () => {
  try {
    await chrome.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    for (const hash of ['#/', '#/learn', '#/problems', '#/p/ps-patterns-01', '#/play']) {
      await open(hash, 'document.querySelector(".sections")');
      await sleep(200);
      const over = await js('document.documentElement.scrollWidth - window.innerWidth');
      expect(over <= 1, `${hash} is ${over}px wider than a phone`);
    }
    await shot('phone-problems');
    await chrome.send('Emulation.setDeviceMetricsOverride', { width: 820, height: 1180, deviceScaleFactor: 1, mobile: true });
    await open('#/p/ps-two-pointers-01', 'document.querySelector(".problem-right .cm-content")');
    const below = await js('document.querySelector(".problem-right").getBoundingClientRect().top >= document.querySelector(".problem-left").getBoundingClientRect().bottom - 1');
    expect(below, 'the code is below the statement');
    await shot('ipad-problem');
  } finally {
    await chrome.send('Emulation.clearDeviceMetricsOverride');
  }
});

await chrome.stop();
stopServer();
const failed = results.filter((r) => r[0] === 'FAIL').length;
console.log(failed ? `${failed} step(s) failed` : `all ${results.length} steps passed`);
process.exit(failed ? 1 : 0);
