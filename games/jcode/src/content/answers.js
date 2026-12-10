// How a read-type challenge (predict / type_detective) is graded, from what Python really did.
// Pure: used by the browser and by the content self-test, so they always agree.

/** Same rule as harness.normalize_output: ignore trailing spaces per line and trailing blank lines. */
export function normalizeOutput(s) {
  const lines = String(s ?? '').replace(/\r\n/g, '\n').split('\n').map((l) => l.replace(/\s+$/, ''));
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines.join('\n');
}

/** The value a choice is compared with, given inspect() output. */
export function actualAnswer(ch, res) {
  if (ch.type === 'predict') return res.error ? null : normalizeOutput(res.stdout);
  if (ch.ask === 'error') return res.error ? res.error.type : 'none';
  if (res.error) return null;
  if (ch.ask === 'type') return res.type_name;
  if (ch.ask === 'value') return res.value_repr;
  return null;
}

/** Indexes of the choices that match what Python did (exactly one, for a valid challenge). */
export function matchingChoices(ch, choices, res) {
  const actual = actualAnswer(ch, res);
  if (actual === null) return [];
  const norm = (c) => (ch.type === 'predict' ? normalizeOutput(c) : String(c).trim());
  return choices.map((c, i) => (norm(c) === actual ? i : -1)).filter((i) => i >= 0);
}

/** Localized field → value for a locale ({en, zh} objects, or a plain value shared by all locales). */
export function forLocale(field, locale) {
  if (field && typeof field === 'object' && !Array.isArray(field) && ('en' in field || 'zh' in field)) {
    return field[locale] ?? field.en;
  }
  return field;
}

/** Does a field differ by locale? */
export const isLocalized = (field) => !!field && typeof field === 'object' && !Array.isArray(field) && 'en' in field;

/** A stable shuffle (by challenge id), so the right answer is not always where the author wrote it. */
export function shuffledOrder(n, seed) {
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const order = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    const j = h % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

/** Tests for one language: `expect_stdout` (and `stdin`) may be {en, zh} when a program prints words. */
export function localizeTests(tests, locale) {
  return (tests || []).map((t) => ({
    ...t,
    ...(t.expect_stdout != null && { expect_stdout: forLocale(t.expect_stdout, locale) }),
    ...(t.stdin != null && { stdin: forLocale(t.stdin, locale) }),
  }));
}
