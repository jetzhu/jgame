// The page's one Python runner, started at load so Python is warm by the time a learner presses Run.
// Views subscribe to its output/input/status while they are on screen.
import { useEffect, useState } from 'preact/hooks';
import { PyRunner, browserPort } from './runner.js';

const subs = { output: new Set(), input: new Set(), status: new Set() };
let lastStatus = { status: 'loading' };

export const TIME_LIMIT_S = 5;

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
 * Console state for one view: output segments, the pending input() prompt, and actions.
 * Segments: {stream: 'stdout'|'stderr'|'input'|'note', text, tone?: 'ok'|'warn'|'bad'}.
 */
export function useConsole() {
  const [segments, setSegments] = useState([]);
  const [prompt, setPrompt] = useState(null); // string while Python waits for a line

  const append = (stream, text, tone) =>
    setSegments((segs) => {
      const last = segs[segs.length - 1];
      if (last && last.stream === stream && stream !== 'note') return [...segs.slice(0, -1), { ...last, text: last.text + text }];
      return [...segs, { stream, text, tone }];
    });

  const [onOutput] = useState(() => (stream, text) => append(stream, text));
  const [onInput] = useState(() => (p) => setPrompt(p));
  useSub('output', onOutput);
  useSub('input', onInput);

  return {
    segments,
    prompt,
    clear: () => {
      setSegments([]);
      setPrompt(null);
    },
    note: (text, tone) => append('note', text, tone),
    submitLine(line) {
      append('input', line + '\n');
      setPrompt(null);
      runner.provideInput(line);
    },
    endInput() {
      setPrompt(null);
      runner.endInput();
    },
    resetPrompt: () => setPrompt(null),
  };
}
