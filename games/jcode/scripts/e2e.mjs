// Browser smoke test: drives headless Chrome over the DevTools protocol against a running jcode server.
// Not part of `npm test` (CI and deploy must not need Chrome). Run after `npm run build`:
//   npm run e2e                                   # starts server.js on a free port
//   JCODE_URL=https://jgame.duckdns.org/jcode/ npm run e2e      # against the live site
// Options: CHROME=/path/to/chrome, SHOTS=dir (save screenshots).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME || 'google-chrome';
const SHOTS = process.env.SHOTS || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function startServer() {
  const proc = spawn(process.execPath, ['server.js'], { cwd: path.join(here, '..'), env: { ...process.env, PORT: '0' } });
  const base = await new Promise((resolve, reject) => {
    proc.stdout.on('data', (d) => {
      const m = String(d).match(/http:\/\/[\d.]+:\d+/);
      if (m) resolve(m[0] + '/');
    });
    proc.on('exit', (c) => reject(new Error(`server exited ${c}`)));
  });
  return { base, stop: () => proc.kill() };
}

async function startChrome() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jcode-e2e-'));
  const proc = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--window-size=1000,1200', 'about:blank']);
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
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const i = ++id;
      pending.set(i, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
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
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}

const { base, stop: stopServer } = process.env.JCODE_URL ? { base: process.env.JCODE_URL, stop() {} } : await startServer();
const chrome = await startChrome();

async function js(expr) {
  const r = await chrome.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`${expr}\n→ ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
  return r.result.value;
}
async function waitFor(expr, ms = 30000, what = expr) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await js(`!!(${expr})`)) return;
    await sleep(100);
  }
  throw new Error(`timed out waiting for: ${what}`);
}
async function go(hash, setup = '') {
  await chrome.send('Page.navigate', { url: base });
  await waitFor('document.readyState === "complete"');
  if (setup) await js(setup);
  await chrome.send('Page.navigate', { url: base + hash });
  await waitFor('document.querySelector(".cm-content") || document.querySelector("#system-check")');
}
const text = (sel) => js(`[...document.querySelectorAll(${JSON.stringify(sel)})].map(e => e.innerText).join("\\n")`);
const click = (label) =>
  js(`(() => { const b = [...document.querySelectorAll("button")].find(b => b.innerText.includes(${JSON.stringify(label)})); if (!b) throw new Error("no button ${label}"); b.click(); })()`);
const answer = (value) =>
  js(`(() => { const i = document.querySelector(".answer input"); i.value = ${JSON.stringify(value)}; i.form.requestSubmit(); })()`);
const pyReady = () => waitFor('document.querySelector(".py-status.ready")', 60000, 'Python ready');
const setCode = (key, code) => `localStorage.setItem("jcode.code.${key}", ${JSON.stringify(code)})`;
async function shot(name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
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
  await go('#/play', setCode('playground', 'print(5, "5")'));
  await pyReady();
  await js('document.querySelector(".toggle input").click()');
  await click('Run');
  await waitFor('document.querySelector(".console").innerText.includes("finished")');
  const out = await text('.console');
  expect(out.includes("5 ‹int› '5' ‹str›"), out);
});

await step('playground: an endless loop hits the time limit, then Run works again', async () => {
  await go('#/play', setCode('playground', 'print("go")\nwhile True:\n    pass'));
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
  await go('#/play', setCode('playground', 'i = 0\nwhile True:\n    i += 1'));
  await pyReady();
  await click('Run');
  await sleep(700);
  await click('Stop');
  await waitFor('document.querySelector(".console").innerText.includes("Stopped")', 3000);
});

await step('playground: an error highlights its line', async () => {
  await go('#/play', setCode('playground', 'a = "3"\nb = 4\nprint(a + b)'));
  await pyReady();
  await click('Run');
  await waitFor('document.querySelector(".error-panel")');
  const err = await text('.error-panel');
  expect(err.includes('TypeError') && err.includes('line 3'), err);
  const lines = await js('[...document.querySelectorAll(".cm-line")].map(l => l.classList.contains("cm-error-line"))');
  expect(JSON.stringify(lines) === '[false,false,true]', `error line marks ${JSON.stringify(lines)}`);
  await shot('error');
});

await step('challenge: the bug fails the tests, the fix passes them', async () => {
  await go('#/try/demo-broken-calculator', 'localStorage.clear()');
  await pyReady();
  await click('Check my answer');
  await waitFor('document.querySelector(".results")');
  let r = await text('.results');
  expect(r.includes('0 of 3') && r.includes('34') && r.includes('Hidden test 3'), r);
  await shot('challenge-fail');
  await go('#/try/demo-broken-calculator', setCode('demo-broken-calculator', 'a = int(input("First number: "))\nb = int(input("Second number: "))\nprint(a + b)\n'));
  await pyReady();
  await click('Check my answer');
  await waitFor('document.querySelector(".results.all")');
  await shot('challenge-pass');
});

await step('challenge: returning text instead of a number is caught', async () => {
  await go('#/try/demo-double-it', setCode('demo-double-it', 'def double(n):\n    return str(n * 2)\n\nprint(double(5))\n'));
  await pyReady();
  await click('Check my answer');
  await waitFor('document.querySelector(".results")');
  const r = await text('.results');
  expect(r.includes("'10'") && r.includes('0 of 4'), r);
});

await step('中文: the whole page switches language', async () => {
  await go('?lang=zh#/try/demo-broken-calculator', 'localStorage.clear()');
  await pyReady();
  const page = await text('body');
  expect(page.includes('坏掉的计算器') && page.includes('检查答案') && page.includes('运行'), page.slice(0, 300));
  await shot('zh');
});

await chrome.stop();
stopServer();
const failed = results.filter((r) => r[0] === 'FAIL').length;
console.log(failed ? `${failed} step(s) failed` : `all ${results.length} steps passed`);
process.exit(failed ? 1 : 0);
