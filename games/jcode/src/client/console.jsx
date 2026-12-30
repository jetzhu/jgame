// Program output, with an inline answer box while input() is waiting, and an error panel.
import { useEffect, useRef } from 'preact/hooks';
import { t } from './i18n.js';

export function Console({ con }) {
  const box = useRef(null);
  const field = useRef(null);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [con.segments, con.prompt]);
  useEffect(() => {
    if (con.prompt !== null) field.current?.focus();
  }, [con.prompt]);

  const empty = !con.segments.length && con.prompt === null;
  return (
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
  );
}

/** Python's error, as Python wrote it (kid-friendly explanations arrive with the coaching milestone). */
export function ErrorPanel({ error }) {
  if (!error) return null;
  return (
    <div class="error-panel" role="alert">
      <div class="error-head">
        <strong>{t('error.title')}</strong>
        {error.line ? <span class="pill">{t('error.line', { line: error.line })}</span> : null}
      </div>
      <pre>{error.traceback || `${error.type}: ${error.message}`}</pre>
    </div>
  );
}
