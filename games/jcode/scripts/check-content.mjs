// Check all content: structure + both languages (validate.js), then run every challenge through Python (selftest.js).
//   npm run content            # everything
//   npm run content -- u8-functions types-quotes-01   # only challenges whose folder or id matches (validation is always global)
import { loadContent } from '../src/content/load.js';
import { validate } from '../src/content/validate.js';
import { selfTest } from '../src/content/selftest.js';
import { loadHarness } from '../test/support/pyodide.js';

const filters = process.argv.slice(2);
const content = loadContent();
const errors = validate(content);
let chosen = content.challenges;
if (filters.length) chosen = chosen.filter((c) => filters.some((f) => c.id.includes(f) || c._dir === f));

const H = await loadHarness();
const problems = selfTest(chosen, H);
for (const e of [...errors, ...problems]) console.log(`✖ ${e}`);
const practiced = new Set(content.challenges.map((c) => c.kp)).size;
if (errors.length || problems.length) {
  console.log(`\n${errors.length} validation error(s), ${problems.length} self-test problem(s)`);
  process.exit(1);
}
console.log(`content OK: ${content.challenges.length} challenges (${chosen.length} self-tested), ${practiced} KPs with practice`);
