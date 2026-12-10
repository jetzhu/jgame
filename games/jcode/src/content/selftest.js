// Content self-test: run every challenge through the real grader (harness.py under Pyodide).
//   code types: the solution passes every test, and the starter fails at least one (in every language);
//   read types: exactly one choice matches what Python really does (in every language).
// `H` is the harness from test/support/pyodide.js. Returns a list of problems (empty = all good).
import { forLocale, isLocalized, matchingChoices, actualAnswer, localizeTests } from './answers.js';
import { READ_TYPES, LOCALES } from './validate.js';

const short = (s, n = 120) => {
  const t = JSON.stringify(s ?? null);
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};

function describeFailure(r) {
  if (r.timeout) return 'timed out';
  if (r.error) return `${r.error.type}: ${r.error.message}`;
  return `input ${short(r.input)} expected ${short(r.expected)} got ${short(r.actual)}`;
}

export function selfTest(challenges, H) {
  const problems = [];
  for (const c of challenges) {
    const w = `challenge ${c.id}`;
    const locales = (fields) => (fields.some(isLocalized) ? LOCALES : ['en']);
    try {
      if (READ_TYPES.includes(c.type)) {
        for (const l of locales([c.code, c.choices])) {
          const code = forLocale(c.code, l);
          const choices = (forLocale(c.choices, l) || []).map(String);
          const res = H.inspect(code, c.type === 'type_detective' && c.ask !== 'error' ? c.probe : null);
          const actual = actualAnswer(c, res);
          if (actual === null) {
            problems.push(`${w} (${l}): the code raised ${res.error?.type}: ${res.error?.message}; a ${c.type}/${c.ask || 'output'} question needs it to run`);
            continue;
          }
          const hits = matchingChoices(c, choices, res);
          if (hits.length !== 1) {
            problems.push(`${w} (${l}): ${hits.length} choices match what Python really gives (${short(actual)}); exactly one must`);
          }
        }
      } else {
        const testFields = (c.tests || []).flatMap((t) => [t.expect_stdout, t.stdin]);
        for (const l of locales([c.starter, c.solution, ...testFields])) {
          const tests = localizeTests(c.tests, l);
          const sol = H.tests(forLocale(c.solution, l), tests);
          if (sol.compile_error) problems.push(`${w} (${l}): solution does not compile: ${sol.compile_error.message} (line ${sol.compile_error.line})`);
          else if (sol.passed !== sol.total) {
            const bad = sol.results.filter((r) => !r.passed).map((r) => `test ${r.i + 1}: ${describeFailure(r)}`);
            problems.push(`${w} (${l}): solution fails ${bad.join('; ')}`);
          }
          const start = H.tests(forLocale(c.starter, l), tests);
          if (!start.compile_error && start.passed === start.total) problems.push(`${w} (${l}): the starter code already passes every test`);
        }
      }
    } catch (e) {
      problems.push(`${w}: self-test crashed: ${e.message}`);
    }
  }
  return problems;
}
