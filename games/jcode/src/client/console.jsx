// Program output, with an inline answer box while input() is waiting, and an error panel.
import { useEffect, useRef, useState } from 'preact/hooks';
import { t, has, pick } from './i18n.js';

/** The output as plain text (what the program printed and what was typed), for copying. */
export const outputText = (segments) => segments.filter((s) => s.stream !== 'note').map((s) => s.text).join('');

export function Console({ con, busy = false, tools = false }) {
  const box = useRef(null);
  const field = useRef(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [con.segments, con.prompt]);
  useEffect(() => {
    if (con.prompt !== null) field.current?.focus();
  }, [con.prompt]);

  const empty = !con.segments.length && con.prompt === null;
  const text = outputText(con.segments);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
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
          <button type="button" class="small ghost" disabled={!text} onClick={copy}>
            {copied ? `✓ ${t('console.copied')}` : `⧉ ${t('console.copy')}`}
          </button>
          <button type="button" class="small ghost" disabled={busy || empty} onClick={con.clear}>
            ⌫ {t('console.clear')}
          </button>
        </div>
      )}
      <div class="console" ref={box} aria-live="polite" aria-label={t('console.label')}>
        {empty && <span class="placeholder">{t('console.empty')}</span>}
        {con.segments.map((s) =>
          s.stream === 'note' ? (
            <div class={`note ${s.tone || ''}`}>{s.text}</div>
          ) : (
            <span class={s.stream}>{s.text}</span>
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
