// Checks every tutor reply before a kid sees it, whichever model wrote it. Pure functions.
//
// A reply fails when it:
//   - leaks the solution: a line of the reference solution appears in it (not counting lines the kid already has or the
//     starter shows), or half or more of the solution's lines do;
//   - has too much code: more than 3 lines in code blocks (2 for local models, which leak more);
//   - is in the wrong language, or too long, or empty.
// Local models get a stricter leak check: names are ignored when comparing, so renaming a variable doesn't sneak a
// solution line through.

const PY_WORDS = new Set(
  ('False None True and as assert async await break class continue def del elif else except finally for from global if import in ' +
    'is lambda nonlocal not or pass raise return try while with yield print input int float str bool len range type list dict ' +
    'set tuple sum min max abs round sorted enumerate zip isinstance append split join strip lower upper format random').split(' '),
);

export const LIMITS = {
  codeLines: { cloud: 3, local: 2 },
  enWords: 120, // outside code
  zhChars: 220, // Chinese characters outside code
  minLineChars: 8, // solution lines shorter than this (normalized) are too generic to count as a leak
  wholeShare: 0.5,
};

/** Strip a comment and all whitespace: `total = total + n  # add` → `total=total+n`. */
export function normalizeLine(line) {
  let out = '';
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      out += ch;
      if (ch === '\\') out += line[++i] ?? '';
      else if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
    } else if (ch === '#') break;
    else if (!/\s/.test(ch)) out += ch;
  }
  return out;
}

/** Names replaced by `_` (keywords, builtins, strings and numbers kept): `score = score + 1` → `_=_+1`. */
export function shapeOf(norm) {
  return norm.replace(/("([^"\\]|\\.)*"|'([^'\\]|\\.)*')|\b[A-Za-z_][A-Za-z0-9_]*\b/g, (m, str) => (str ? m : PY_WORDS.has(m) ? m : '_'));
}

const lines = (code) => String(code || '').split('\n');

/** Code the reply shows: lines of fenced blocks, and each `inline span`. */
export function codeIn(text) {
  const blocks = [];
  const fence = /```[a-zA-Z0-9]*\n?([\s\S]*?)```/g;
  let m;
  while ((m = fence.exec(text))) blocks.push(m[1]);
  const rest = text.replace(fence, ' ');
  const inline = [...rest.matchAll(/`([^`\n]+)`/g)].map((x) => x[1]);
  const blockLines = blocks.flatMap(lines).filter((l) => l.trim());
  return { blockLines, inline, prose: rest.replace(/`[^`\n]+`/g, ' ') };
}

/**
 * @param {string} text the reply
 * @param {{locale: 'en'|'zh', solution?: string, starter?: string, code?: string, local?: boolean}} ctx
 * @returns {{ok: boolean, problems: string[]}}
 */
export function checkReply(text, { locale = 'en', solution = '', starter = '', code = '', local = false } = {}) {
  const problems = [];
  const reply = String(text || '').trim();
  if (!reply) return { ok: false, problems: ['empty'] };
  const { blockLines, inline, prose } = codeIn(reply);

  if (blockLines.length > LIMITS.codeLines[local ? 'local' : 'cloud']) problems.push('too_much_code');

  // ---- solution leak
  const key = local ? (l) => shapeOf(normalizeLine(l)) : (l) => normalizeLine(l);
  const known = new Set([...lines(starter), ...lines(code)].map(key));
  const secret = lines(solution)
    .map((l) => ({ norm: normalizeLine(l), key: key(l) }))
    .filter((l) => l.norm.length >= LIMITS.minLineChars && !known.has(l.key));
  if (secret.length) {
    const shown = new Set([...blockLines, ...inline].map(key));
    const flat = key(reply.replace(/`/g, ' ').replace(/\n/g, ' '));
    const leaked = secret.filter((l) => shown.has(l.key) || flat.includes(l.key));
    if (leaked.length && (leaked.some((l) => shown.has(l.key)) || leaked.length / secret.length >= LIMITS.wholeShare)) problems.push('solution_leak');
  }

  // ---- language and length (code doesn't count)
  const cjk = (prose.match(/[㐀-鿿]/g) || []).length;
  const latinWords = (prose.match(/[A-Za-z]{2,}/g) || []).length;
  if (locale === 'zh') {
    if (cjk < 4 || cjk / (cjk + latinWords) < 0.5) problems.push('wrong_language');
    if (cjk > LIMITS.zhChars) problems.push('too_long');
  } else {
    if (cjk > 0) problems.push('wrong_language');
    if (latinWords > LIMITS.enWords) problems.push('too_long');
  }
  return { ok: problems.length === 0, problems };
}

/** Remove a local reasoning model's <think>…</think> block and trim. */
export const cleanReply = (text) =>
  String(text || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^\s*<think>[\s\S]*$/i, '')
    .trim();
