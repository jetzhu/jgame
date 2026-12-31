// Program output, with an inline answer box while input() is waiting, and an error panel.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t, has, pick } from './i18n.js';
import { OUTPUT_SIZES, useOutputSize, setOutputSize, nextOutputSize, formatChars } from './outsize.js';

/** The output as plain text (what the program printed and what was typed, and where some was skipped), for copying. */
export const outputText = (segments) =>
  segments.reduce((text, s) => {
    if (s.kind === 'skip') return `${text}${text && !text.endsWith('\n') ? '\n' : ''}${s.text}\n`;
    return s.stream === 'note' ? text : text + s.text;
  }, '');

/**
 * Finished pieces of a long output are blocks that the page skips drawing while they are off screen. Each reserves
 * the height it will take: its rows, counting a long line as the rows it wraps to at the box's width in characters
 * (worked out once per block and width). The browser keeps the real height once a block has been drawn.
 */
const rowCache = new WeakMap();
const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/;
const NEEDS_CARE = /[\t\u1100-\uffff]/;

/** Rows one line takes in a box `cols` characters wide: tabs to the next multiple of 8, wide (CJK) characters two
 * columns, and wrapping at spaces the way pre-wrap does (a word that doesn't fit moves to the next row). */
function lineRows(line, cols) {
  if (line.length <= cols && !NEEDS_CARE.test(line)) return 1;
  let rows = 1;
  let col = 0;
  let afterSpace = 0; // the column just after the last space on this row
  for (const ch of line) {
    const space = ch === ' ' || ch === '\t';
    const wide = !space && WIDE.test(ch);
    const w = ch === '\t' ? 8 - (col % 8) : wide ? 2 : 1;
    if (col + w > cols && !space) {
      // spaces at the end of a row hang past the edge; a word moves down whole, but a row can break before any
      // wide (CJK) character
      rows++;
      col = afterSpace > 0 && !wide ? Math.max(0, col - afterSpace) : 0;
      afterSpace = 0;
    }
    col += w;
    if (space || wide) afterSpace = col; // a row can also break after these
  }
  return rows;
}

function rowsFor(seg, cols) {
  let byCols = rowCache.get(seg);
  if (!byCols) rowCache.set(seg, (byCols = new Map()));
  let rows = byCols.get(cols);
  if (rows === undefined) {
    rows = 0;
    let start = 0;
    const text = seg.text;
    while (start < text.length) {
      let end = text.indexOf('\n', start);
      if (end < 0) end = text.length;
      rows += lineRows(text.slice(start, end), cols);
      start = end + 1;
    }
    byCols.set(cols, rows);
  }
  return rows;
}

/** The size picker in the output's toolbar. */
function SizePicker({ busy }) {
  const size = useOutputSize();
  return (
    <label class="out-size" title={t('console.sizeTip')}>
      <span>{t('console.size')}</span>
      <select value={size.id} disabled={busy} onChange={(e) => setOutputSize(e.currentTarget.value)}>
        {OUTPUT_SIZES.map((s) => (
          <option value={s.id}>{t(`console.size.${s.id}`)}</option>
        ))}
      </select>
    </label>
  );
}

/** Under the "output was cut" note: a button to keep more next time, or what the size is now. */
function KeepMore({ from }) {
  const size = useOutputSize();
  const next = nextOutputSize(from);
  const rank = (id) => OUTPUT_SIZES.findIndex((s) => s.id === id);
  if (rank(size.id) > rank(from)) return <div class="note-more">{t('run.sizeChanged', { name: t(`console.size.${size.id}`) })}</div>;
  if (size.id !== from || !next) return null;
  const keepMore = () => {
    setOutputSize(next.id);
    document.querySelector('.runbar .primary')?.focus(); // the next thing to do: run it again
  };
  return (
    <div class="note-more">
      <button type="button" class="small" title={t('run.keepMoreTip', { size: formatChars(next.chars) })} onClick={keepMore}>
        {t('run.keepMore')}
      </button>
    </div>
  );
}

export function Console({ con, busy = false, tools = false }) {
  const box = useRef(null);
  const field = useRef(null);
  const [copied, setCopied] = useState(false);
  // The output follows its end while it grows, unless the learner has scrolled up to read; a new run follows again.
  // It also stays at the end when the box changes size (an error or a coach note appears under it).
  const atEnd = useRef(true);
  const toEnd = () => {
    if (box.current && atEnd.current) box.current.scrollTop = box.current.scrollHeight;
  };
  useEffect(() => {
    if (!con.segments.length) atEnd.current = true;
    toEnd();
    const raf = requestAnimationFrame(toEnd); // once the new piece is laid out
    return () => cancelAnimationFrame(raf);
  }, [con.segments, con.prompt]);
  // the box's width in characters, for the blocks' reserved heights
  const probe = useRef(null);
  const [cols, setCols] = useState(80);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => {
      const cs = getComputedStyle(el);
      const inner = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const ch = probe.current?.getBoundingClientRect().width / 10;
      if (inner > 0 && ch > 0) setCols(Math.max(10, Math.floor(inner / ch)));
      toEnd();
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (probe.current) ro.observe(probe.current); // the text size buttons change the characters' width
    measure();
    return () => ro.disconnect();
  }, []);
  // Only the learner's own scrolling decides: the page also moves the scroll position itself (keeping its place when
  // off-screen pieces get their real height), and that must not stop the output from following its end.
  const touched = useRef(0);
  const byHand = () => (touched.current = Date.now());
  const onScroll = () => {
    if (Date.now() - touched.current > 1000) return;
    const el = box.current;
    atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  };
  useEffect(() => {
    if (con.prompt !== null) field.current?.focus();
  }, [con.prompt]);

  const empty = !con.segments.length && con.prompt === null;
  const printed = con.segments.some((s) => s.stream !== 'note');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(outputText(con.segments)); // built only when asked: it can be millions long
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* no clipboard (not a secure page) */
    }
  };
  return (
    <div class="console-wrap">
      <span class="char-probe" ref={probe} aria-hidden="true">
        0000000000
      </span>
      {tools && (
        <div class="console-tools">
          <SizePicker busy={busy} />
          <button type="button" class="small ghost" disabled={!printed} onClick={copy}>
            {copied ? `✓ ${t('console.copied')}` : `⧉ ${t('console.copy')}`}
          </button>
          <button type="button" class="small ghost" disabled={busy || empty} onClick={con.clear}>
            ⌫ {t('console.clear')}
          </button>
        </div>
      )}
      <div class="console" ref={box} onScroll={onScroll} onWheel={byHand} onTouchMove={byHand} onPointerDown={byHand} onKeyDown={byHand} aria-live="polite" aria-label={t('console.label')}>
        {empty && <span class="placeholder">{t('console.empty')}</span>}
        {con.segments.map((s) =>
          s.stream === 'note' ? (
            <div class={`note ${s.tone || ''} ${s.kind || ''}`}>
              {s.text}
              {s.more && <KeepMore from={s.more} />}
            </div>
          ) : (
            s.blk ? (
              <span class={`${s.stream} blk`} style={`contain-intrinsic-size: auto calc(${rowsFor(s, cols)} * 1.5em); contain-intrinsic-size: auto calc(${rowsFor(s, cols)} * 1lh)`}>
                {s.text}
              </span>
            ) : (
              <span class={s.stream}>{s.text}</span>
            )
          ),
        )}
        {con.prompt !== null && (
          <form
            class="answer"
            onSubmit={(e) => {
              e.preventDefault();
              con.submitLine(field.current.value);
              field.current.value = '';
            }}
          >
            <input ref={field} type="text" autocomplete="off" autocapitalize="off" autocorrect="off" enterkeyhint="send" spellcheck={false} aria-label={t('console.answer')} placeholder={t('console.answer')} />
            <button type="submit">↵</button>
          </form>
        )}
      </div>
    </div>
  );
}

/**
 * Python's error, as Python wrote it. The "line 3" label jumps to that line when `onLine` is given. With `help`
 * (coaching lines from the misconception catalogue) or, failing that, a plain explanation of the error's kind,
 * the playground says what the error usually means; challenges have their own Coach box instead.
 */
export function ErrorPanel({ error, onLine = null, help = null }) {
  if (!error) return null;
  const generic = `errhelp.${error.type}`;
  const lines = help === null ? [] : help.length ? help : has(generic) ? [t(generic)] : [];
  return (
    <div class="error-panel" role="alert">
      <div class="error-head">
        <strong>{t('error.title')}</strong>
        {error.line ? (
          onLine ? (
            <button type="button" class="pill pill-btn" onClick={() => onLine(error.line)} title={t('error.goTo', { line: error.line })}>
              {t('error.line', { line: error.line })} ↗
            </button>
          ) : (
            <span class="pill">{t('error.line', { line: error.line })}</span>
          )
        ) : null}
      </div>
      <pre>{error.traceback || `${error.type}: ${error.message}`}</pre>
      {lines.length > 0 && (
        <div class="error-help">
          <div class="coach-head">🧭 {t('error.helpTitle')}</div>
          {lines.map((l) => (
            <p>{typeof l === 'string' ? l : pick(l)}</p>
          ))}
        </div>
      )}
    </div>
  );
}
