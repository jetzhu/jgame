// Program output, with an inline answer box while input() is waiting, and an error panel.
import { useEffect, useRef, useState } from 'preact/hooks';
import { t, has, pick } from './i18n.js';
import { OUTPUT_SIZES, useOutputSize, setOutputSize, nextOutputSize, formatChars } from './outsize.js';

/** The output as plain text (what the program printed and what was typed, and where some was skipped), for copying. */
export const outputText = (segments) =>
  segments.reduce((text, s) => {
    if (s.kind === 'skip') return `${text}${text && !text.endsWith('\n') ? '\n' : ''}${s.text}\n`;
    return s.stream === 'note' ? text : text + s.text;
  }, '');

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
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(toEnd);
    ro.observe(el);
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
            <span class={s.blk ? `${s.stream} blk` : s.stream} style={s.blk ? `contain-intrinsic-size: auto calc(${s.lines} * 1.5em); contain-intrinsic-size: auto calc(${s.lines} * 1lh)` : undefined}>
              {s.text}
            </span>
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
