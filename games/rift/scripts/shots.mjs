// Art review: screenshots of the debug gallery scenes (src/client/gallery.js) plus renderer timing.
//   npm run build && node scripts/shots.mjs [outDir] [scene ...]
// Scenes: units buildings battle base terrain far fire ash damaged salvage through teams teams-far (default: all; veil,
// veil-far, veil-live (Lie low: own units dimmed with the eye mark, enemy shimmer, the reveal ring; H1); deep and
// deep-far (the Deep Tier structures), governor, governor-far, governor-near (Chapter 2's Sink Governor), patrol, patrol-far (routes and guard tethers) and autonomy, autonomy-far (Base
// Autonomy badges), casters, casters-far (Deep Tier casters, statuses, wind-up rings), utility, utility-far, utility-live
// (Deep Tier utility units in both forms, their effects), siege, siege-far, siege-live (Deep Tier siege units, markers,
// brambles, a Shaken tower; M6), pinnacles, pinnacles-far, pinnacles-live (Deep Tier pinnacles, their powers; M7) on
// request; teams and
// teams-far take a map after @, e.g. teams@saltire; game8, game8-far and game8-classic (the Classic roster only) on request). Each scene gets a fresh page. Prints the mean JS time of
// Renderer.draw per scene and the sprite cache size;
// headless Chrome here rasterises in software, so treat the numbers as relative (before vs after a change).
import path from 'node:path';
import { sleep, startServer, startChrome, pageHelpers } from './cdp.mjs';

const out = path.resolve(process.argv[2] || 'shots');
const scenes = process.argv.slice(3).length ? process.argv.slice(3) : ['units', 'buildings', 'battle', 'base', 'terrain', 'far', 'fire', 'ash', 'damaged', 'salvage', 'through', 'teams', 'teams-far'];
const server = process.env.RIFT_URL ? { base: process.env.RIFT_URL, stop() {} } : await startServer();
const chrome = await startChrome('1600,900');
const { js, waitFor, open, screenshot } = pageHelpers(chrome, server.base);
try {
  for (const scene of scenes) {
    await open('#debug');
    await waitFor('window.__rift');
    await js(`window.__rift.gallery(${JSON.stringify(scene)})`);
    // live scenes: let the action develop (battle: armies meet; base: workers mine)
    await sleep(scene === 'battle' || scene === 'far' ? 5000 : scene === 'base' || scene === 'fire' ? 4000 : 1200);
    // the first view's terrain is drawn from a quick pass and sharpened over the next frames: wait for it, so the
    // shot shows the final ground and the timing leaves the refinement out
    // (the veil scenes view as a player, not a spectator: drafts in unexplored ground are never refined, so only the
    // explored ones are waited for)
    await waitFor(scene.startsWith('veil') ? `[...window.__rift.S.ui.renderer.drafts.values()].every((d) => !window.__rift.S.ui.vision.exploredAt((d.cx * 32 + 16) * 256, (d.cy * 32 + 16) * 256))` : 'window.__rift.S.ui.renderer.drafts.size === 0', 60000, 'terrain refined');
    const ms = await js(`(async () => {
      const r = window.__rift.S.ui.renderer, orig = r.draw.bind(r); let n = 0, t = 0;
      r.draw = (v) => { const a = performance.now(); orig(v); t += performance.now() - a; n++; };
      await new Promise((res) => setTimeout(res, 1500));
      r.draw = orig;
      const c = window.__riftArt && window.__riftArt.cache; // the sprite cache after this scene (each scene loads a fresh page)
      return (n ? (t / n).toFixed(2) + ' ms/frame over ' + n + ' frames' : 'no frames') + (c ? ', sprite cache ' + (c.bytes / 1048576).toFixed(1) + ' MB' : '');
    })()`);
    await screenshot(path.join(out, `${scene}.png`));
    console.log(`${scene}: ${ms}`);
  }
  if (chrome.errors.length) console.log('console errors:\n  ' + chrome.errors.join('\n  '));
} finally {
  await chrome.stop();
  server.stop();
}
