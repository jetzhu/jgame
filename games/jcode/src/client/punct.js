// Typing Python on an iPad or with a Chinese keyboard: smart quotes (“ ” ‘ ’) and full-width punctuation
// (（ ） ： ， …) look right but make Python stop with "invalid character". The editor swaps them for the plain
// characters Python wants as they are typed.
//
// Quotes are always swapped: a curly quote is never what a Python string needs as its delimiter, and inside a
// string a plain quote reads the same. Other full-width marks are swapped only in code. Inside a string or a
// comment they are real text (print("你好，世界")) and stay as typed.

const QUOTES = { '“': '"', '”': '"', '„': '"', '＂': '"', '‘': "'", '’': "'", '＇': "'" };

const FULL_WIDTH = {
  '（': '(', '）': ')', '［': '[', '］': ']', '【': '[', '】': ']', '｛': '{', '｝': '}',
  '：': ':', '，': ',', '；': ';', '。': '.', '＝': '=', '＋': '+', '－': '-', '＊': '*', '／': '/',
  '＜': '<', '＞': '>', '《': '<', '》': '>', '！': '!', '＃': '#', '％': '%', '＿': '_', '　': ' ',
};

/** The plain character for a typed character, or null to keep it. `inText`: inside a string or a comment. */
export function plainChar(ch, inText) {
  if (QUOTES[ch]) return QUOTES[ch];
  if (!inText && FULL_WIDTH[ch]) return FULL_WIDTH[ch];
  return null;
}

/**
 * The text with every character swapped as plainChar would; null when nothing changes. `inText`: where the text
 * starts. A keyboard can commit several characters at once (“a，b”), so quotes and # inside the text are followed too.
 */
export function plainText(text, inText) {
  let changed = false;
  let quote = null; // the quote that opened a string inside this text
  let comment = false;
  const out = [...text].map((ch) => {
    const p = plainChar(ch, inText || quote !== null || comment);
    const c = p ?? ch;
    if (p !== null) changed = true;
    if (!inText && !comment) {
      if (quote === null && (c === '"' || c === "'")) quote = c;
      else if (c === quote) quote = null;
      else if (quote === null && c === '#') comment = true;
    }
    if (c === '\n') comment = false;
    return c;
  });
  return changed ? out.join('') : null;
}

const TEXT_NODES = new Set(['String', 'FormatString', 'Comment']);

/** Is position `pos` inside a string or a comment? `tree`: the Python syntax tree of `doc` (a CodeMirror Text). */
export function inTextAt(tree, doc, pos) {
  for (let n = tree.resolveInner(pos, -1); n; n = n.parent) {
    if (!TEXT_NODES.has(n.name)) continue;
    if (n.name === 'Comment' || pos < n.to) return true; // a comment runs to the end of its line
    // The cursor sits right at the end of a string: inside it only if the string is not closed yet.
    const s = doc.sliceString(n.from, n.to);
    const m = s.match(/^[a-zA-Z]*("""|'''|"|')/);
    if (!m) return false;
    return s.length < m[0].length + m[1].length || !s.endsWith(m[1]);
  }
  return false;
}
