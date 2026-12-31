// The page's one Python runner, started at load so Python is warm by the time a learner presses Run.
// Views subscribe to its output/input/status while they are on screen.
import { useEffect, useState } from 'preact/hooks';
import { PyRunner, browserPort } from './runner.js';
import { t } from './i18n.js';

const subs = { output: new Set(), input: new Set(), status: new Set() };
let lastStatus = { status: 'loading' };

export const TIME_LIMIT_S = 5;
const OUTPUT_MS = 60;
const CHUNK = 16_384;

export const runner = new PyRunner({
  createPort: browserPort(__WORKER_URL__), // hashed URL injected by build.mjs
  timeLimitMs: TIME_LIMIT_S * 1000,
  onOutput: (stream, text) => subs.output.forEach((f) => f(stream, text)),
  onInput: (prompt) => subs.input.forEach((f) => f(prompt)),
  onStatus: (status, detail) => {
    lastStatus = { status, ...detail };
    subs.status.forEach((f) => f(lastStatus));
  },
});

function useSub(kind, fn) {
  useEffect(() => {
    subs[kind].add(fn);
    return () => subs[kind].delete(fn);
  }, [fn]);
}

/** {status: 'loading'|'ready'|'running'|'restarting'|'error', python?, message?} */
export function usePyStatus() {
  const [s, setS] = useState(lastStatus);
  useEffect(() => {
    subs.status.add(setS);
    setS(lastStatus);
    return () => subs.status.delete(setS);
  }, []);
  return s;
}

/**
 * A skip marker from the harness: 'pending' while output is being skipped, then '<lines>,<chars>' just before the
 * kept end, which replaces the pending note in place.
 */
export function mergeSkip(segs, text) {
  if (text === 'pending') return [...segs, { stream: 'note', kind: 'skip', pending: true, text: t('run.skipping') }];
  const [lines, chars] = String(text).split(',').map(Number);
  const key = lines > 1 ? 'run.skippedLines' : lines === 1 ? 'run.skippedLine' : 'run.skippedChars';
  const seg = { stream: 'note', kind: 'skip', text: t(key, { n: (lines || chars || 0).toLocaleString() }) };
  const i = segs.findLastIndex((s) => s.kind === 'skip' && s.pending);
  return i < 0 ? [...segs, seg] : [...segs.slice(0, i), seg, ...segs.slice(i + 1)];
}

/**
 * Add printed text to the console's pieces. Long output is kept in pieces of about CHUNK characters, each closed at
 * the end of a line and shown as its own block (`blk`, with its line count), so the page lays out only the new piece
 * and skips pieces that are off screen. As one growing run of text, millions of characters froze a slow tablet.
 * A piece that began mid-line (after another stream's text) stays inline, so a line is never split across blocks.
 */
export function appendOutput(segs, stream, text) {
  const out = segs.slice();
  const last = out[out.length - 1];
  let cur;
  if (last && last.stream === stream && !last.blk) cur = out.pop();
  else cur = { stream, text: '', start: !last || last.stream === 'note' || last.text.endsWith('\n') };
  let rest = text;
  while (rest) {
    const room = CHUNK - cur.text.length;
    const nl = rest.length > room ? rest.indexOf('\n', Math.max(0, room - 1)) : -1;
    if (nl < 0) {
      cur = { ...cur, text: cur.text + rest };
      // A very long line (print with end="" in a loop) is split too, or the page lays the whole of it out again on
      // every update. Only far past a normal piece, and at a space where there is one, so a word or number is not cut.
      if (cur.start && cur.text.length > 4 * CHUNK) {
        const space = cur.text.lastIndexOf(' ', cur.text.length - CHUNK);
        const cut = space > CHUNK ? space + 1 : cur.text.length - CHUNK;
        out.push({ ...cur, text: cur.text.slice(0, cut), blk: true, lines: 1 });
        cur = { stream, text: cur.text.slice(cut), start: true };
      }
      break;
    }
    const closed = cur.text + rest.slice(0, nl + 1);
    out.push({ ...cur, text: closed, blk: cur.start, lines: cur.start ? closed.split('\n').length - 1 : undefined });
    rest = rest.slice(nl + 1);
    cur = { stream, text: '', start: true };
  }
  if (cur.text) out.push(cur);
  return out;
}

/**
 * Console state for one view: output segments, the pending input() prompt, and actions.
 * Segments: {stream: 'stdout'|'stderr'|'input'|'note', text, tone?: 'ok'|'warn'|'bad'}.
 */
export function useConsole() {
  const [segments, setSegments] = useState([]);
  const [prompt, setPrompt] = useState(null); // string while Python waits for a line
  // Output is gathered and shown at most every OUTPUT_MS: redrawing a long console for every printed line can freeze
  // the page when a loop prints thousands of lines. Notes and typed answers first show the output before them.
  const [q] = useState(() => ({ items: [], timer: null }));

  const merge = (segs, [stream, text, tone, extra]) => {
    if (stream === 'skip') return mergeSkip(segs, text);
    if (stream === 'note') return [...segs, { stream, text, tone, ...extra }];
    return appendOutput(segs, stream, text);
  };
  const flushOutput = () => {
    clearTimeout(q.timer);
    q.timer = null;
    if (!q.items.length) return;
    const items = q.items;
    q.items = [];
    setSegments((segs) => items.reduce(merge, segs));
  };
  const append = (stream, text, tone, extra) => {
    flushOutput();
    setSegments((segs) => merge(segs, [stream, text, tone, extra]));
  };

  const [onOutput] = useState(() => (stream, text) => {
    q.items.push([stream, text]);
    if (!q.timer) q.timer = setTimeout(flushOutput, OUTPUT_MS);
  });
  const [onInput] = useState(() => (p) => {
    flushOutput(); // the question shows right after what was printed before it
    setPrompt(p);
  });
  useSub('output', onOutput);
  useSub('input', onInput);
  useEffect(() => () => clearTimeout(q.timer), []);

  return {
    segments,
    prompt,
    clear: () => {
      clearTimeout(q.timer);
      q.timer = null;
      q.items = [];
      setSegments([]);
      setPrompt(null);
    },
    /** A message in the console; `extra` is kept on the segment (e.g. {more: sizeId} for the "Keep more" button). */
    note: (text, tone, extra) => append('note', text, tone, extra),
    submitLine(line) {
      append('input', line + '\n');
      setPrompt(null);
      runner.provideInput(line);
    },
    endInput() {
      setPrompt(null);
      runner.endInput();
    },
    /** After a run: a "skipping…" note whose end never came (Python was restarted) says the end was lost. */
    settleSkips: () => {
      flushOutput();
      setSegments((segs) =>
        segs.some((x) => x.kind === 'skip' && x.pending)
          ? segs.map((x) => (x.kind === 'skip' && x.pending ? { stream: 'note', kind: 'skip', text: t('run.skippedLost') } : x))
          : segs,
      );
    },
    resetPrompt: () => {
      flushOutput(); // the run is over: show the last of its output now
      setPrompt(null);
    },
  };
}
