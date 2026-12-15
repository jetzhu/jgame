// Home-screen icons (docs/TOUCH.md 6.7): iOS takes no SVG touch icon, so public/favicon.svg is rendered in headless
// Chrome to public/icon-180.png (apple-touch-icon), icon-192.png and icon-512.png (manifest.json). The PNGs are
// committed; re-run after changing favicon.svg:
//   node scripts/icons.mjs
// The square is drawn full bleed (no rounded corners): iOS and Android round the icon themselves.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sleep, startChrome } from './cdp.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.join(here, '..', 'public');
const svg = fs.readFileSync(path.join(pub, 'favicon.svg'), 'utf8').replace(/<rect([^>]*?)\s+rx="[\d.]+"/, '<rect$1');
const chrome = await startChrome('600,600');
try {
  for (const size of [180, 192, 512]) {
    await chrome.send('Emulation.setDeviceMetricsOverride', { width: size, height: size, deviceScaleFactor: 1, mobile: false });
    const html = `<!doctype html><html><body style="margin:0;background:#0b1016">${svg.replace('<svg ', `<svg width="${size}" height="${size}" style="display:block" `)}</body></html>`;
    await chrome.send('Page.navigate', { url: 'data:text/html;base64,' + Buffer.from(html).toString('base64') });
    await sleep(400);
    const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: size, height: size, scale: 1 } });
    const file = path.join(pub, `icon-${size}.png`);
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    console.log(`${path.relative(process.cwd(), file)} (${size}x${size})`);
  }
} finally {
  await chrome.stop();
}
