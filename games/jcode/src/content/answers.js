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
    ...(t.check_text != null && { check_text: forLocale(t.check_text, locale) }),
  }));
}

// ------------------------------------------------------------------------------------------ puzzles: parsons and fill

export const INDENT = '    ';
/** "___" on its own (not part of a longer name): one blank in a fill-in template. */
export const BLANK = /(?<![A-Za-z0-9_])___(?![A-Za-z0-9_])/g;

/** Code lines of a program: no blank lines; {text, indent} with indent in steps of 4 spaces. */
export function codeLines(code) {
  return String(code ?? '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => {
      const lead = l.match(/^ */)[0].length;
      return { text: l.trim(), indent: Math.floor(lead / INDENT.length) };
    });
}

/**
 * The blocks a Parsons puzzle shows: the solution's lines plus any distractors, in a stable shuffled order that is
 * never the solution's own order. Each block: {text, indent?} (indent only when it is given to the kid).
 */
export function parsonsBlocks(c, locale, { meta = false } = {}) {
  const lines = codeLines(forLocale(c.solution, locale));
  const extra = (forLocale(c.distractors, locale) || []).map((d) => ({ text: String(d).trim(), indent: 0, distractor: true }));
  const all = [...lines, ...extra];
  let order = shuffledOrder(all.length, c.id);
  if (order.every((v, i) => v === i) && all.length > 1) order = [...order.slice(1), order[0]];
  if (meta) return order.map((i) => all[i]); // the true indent and distractor flag (self-test only)
  return order.map((i) => (c.indent === 'given' ? { text: all[i].text, indent: all[i].indent } : { text: all[i].text }));
}

/** A Parsons arrangement → program. placed: [{b: block index, indent}] in program order. */
export function assembleParsons(blocks, placed) {
  return placed.map((p) => INDENT.repeat(Math.max(0, p.indent ?? blocks[p.b]?.indent ?? 0)) + (blocks[p.b]?.text ?? '')).join('\n') + '\n';
}

/** The pieces of a fill-in template: code text and blanks alternate (n blanks → n+1 text pieces). */
export const splitTemplate = (template) => String(template ?? '').split(BLANK);

/** A fill-in template with its blanks filled in (missing values stay empty). */
export function fillTemplate(template, values) {
  const parts = splitTemplate(template);
  return parts.map((p, i) => (i ? String(values?.[i - 1] ?? '') : '') + p).join('');
}

/** The reference solution of any code-type challenge in a locale (fill: the template with its intended blanks). */
export function solutionOf(c, locale) {
  if (c.type === 'fill') return fillTemplate(forLocale(c.template, locale), forLocale(c.blanks, locale));
  return forLocale(c.solution, locale);
}

/** The code the kid starts from or is shown: the reference for "the kid already has this" in the tutor's leak check. */
export function visibleCode(c, locale) {
  if (c.type === 'parsons') return assembleParsons(forLocale(c.blocks, locale) || [], (forLocale(c.blocks, locale) || []).map((_, b) => ({ b })));
  if (c.type === 'fill') return splitTemplate(forLocale(c.template, locale)).join('');
  return forLocale(c.starter, locale) ?? forLocale(c.code, locale) ?? '';
}
