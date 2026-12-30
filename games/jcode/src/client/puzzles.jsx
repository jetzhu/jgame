// Puzzles: Parsons (put the code blocks in order, and indent them) and fill in the blanks. Each turns the kid's
// pieces into a program that is run and checked like any code challenge (so any order or answer that works counts).
// Every change can be undone (↶ Undo above the puzzle), including Start over: a tablet has no Ctrl+Z.
import { useRef, useState } from 'preact/hooks';
import { t } from './i18n.js';
import { forLocale, assembleParsons, splitTemplate, fillTemplate } from '../content/answers.js';

const MAX_INDENT = 3;

/** State saved in this browser, per challenge (like the code editor). */
function useSaved(key, initial) {
  const storageKey = `jcode.${key}`;
  const [value, setValue] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(storageKey)) ?? initial;
    } catch {
      return initial;
    }
  });
  const update = (v) => {
    setValue(v);
    try {
      if (JSON.stringify(v) === JSON.stringify(initial)) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, JSON.stringify(v));
    } catch {
      /* storage blocked: kept for this visit */
    }
  };
  return [value, update];
}

const UNDO_STEPS = 100;

/**
 * Undo for a value: set(v) remembers the value before it. Changes in the same `group` (typing into one blank)
 * count as one step.
 */
function useUndo(value, setValue) {
  const past = useRef([]);
  const lastGroup = useRef(null);
  const [, bump] = useState(0);
  return {
    set(v, group = null) {
      if (group === null || group !== lastGroup.current) {
        past.current.push(value);
        if (past.current.length > UNDO_STEPS) past.current.shift();
      }
      lastGroup.current = group;
      setValue(v);
      bump((n) => n + 1);
    },
    undo() {
      lastGroup.current = null;
      if (!past.current.length) return;
      setValue(past.current.pop());
      bump((n) => n + 1);
    },
    canUndo: past.current.length > 0,
  };
}

function UndoBar({ h }) {
  return (
    <div class="puzzle-tools">
      <button type="button" class="small" disabled={!h.canUndo} onClick={h.undo} aria-label={t('edit.undo')}>
        ↶ {t('edit.undo')}
      </button>
    </div>
  );
}

/**
 * The puzzle of a parsons/fill challenge: {code, reset, view}. For other types it is inert (hooks run in every
 * challenge, so this is always called).
 */
export function usePuzzle(ch, locale, { onRun } = {}) {
  const blocks = ch.type === 'parsons' ? forLocale(ch.blocks, locale) || [] : [];
  const template = ch.type === 'fill' ? forLocale(ch.template, locale) || '' : '';
  const blanks = splitTemplate(template).length - 1;
  const [placed, setPlaced] = useSaved(`parsons.${ch.id}.${locale}`, []);
  const [values, setValues] = useSaved(`fill.${ch.id}.${locale}`, Array(Math.max(0, blanks)).fill(''));
  // drop anything a content update made stale
  const valid = placed.filter((p) => p && Number.isInteger(p.b) && p.b < blocks.length);
  const placedH = useUndo(valid, setPlaced);
  const valuesH = useUndo(values, setValues);
  if (ch.type === 'parsons') {
    return {
      code: assembleParsons(blocks, valid),
      changed: valid.length > 0,
      reset: () => valid.length && placedH.set([]),
      view: (
        <>
          <UndoBar h={placedH} />
          <ParsonsBoard blocks={blocks} placed={valid} setPlaced={(v) => placedH.set(v)} kidIndent={ch.indent !== 'given'} />
        </>
      ),
    };
  }
  if (ch.type === 'fill') {
    return {
      code: fillTemplate(template, values),
      changed: values.some(Boolean),
      reset: () => values.some(Boolean) && valuesH.set(Array(blanks).fill('')),
      view: (
        <>
          <UndoBar h={valuesH} />
          <FillTemplate template={template} values={values} setValues={valuesH.set} onRun={onRun} />
        </>
      ),
    };
  }
  return null;
}

// ------------------------------------------------------------------------------------------ Parsons

function ParsonsBoard({ blocks, placed, setPlaced, kidIndent }) {
  const [drag, setDrag] = useState(null); // {from: 'pool'|'program', i}
  const used = new Set(placed.map((p) => p.b));
  const pool = blocks.map((b, i) => ({ ...b, i })).filter((b) => !used.has(b.i));
  const indentOf = (p) => (kidIndent ? (p.indent ?? 0) : (blocks[p.b]?.indent ?? 0));

  const add = (b, at = placed.length) => {
    const next = [...placed];
    // a new line starts where the line above it is (or one step in, after a line ending with ":")
    const above = next[at - 1];
    const indent = !kidIndent ? undefined : above ? indentOf(above) + (blocks[above.b].text.endsWith(':') ? 1 : 0) : 0;
    next.splice(at, 0, { b, indent: Math.min(MAX_INDENT, indent ?? 0) });
    setPlaced(next);
  };
  const remove = (i) => setPlaced(placed.filter((_, j) => j !== i));
  const move = (i, to) => {
    if (to < 0 || to >= placed.length) return;
    const next = [...placed];
    const [p] = next.splice(i, 1);
    next.splice(to, 0, p);
    setPlaced(next);
  };
  const indent = (i, d) => setPlaced(placed.map((p, j) => (j === i ? { ...p, indent: Math.max(0, Math.min(MAX_INDENT, (p.indent ?? 0) + d)) } : p)));

  const dropAt = (at) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!drag) return;
    if (drag.from === 'pool') add(drag.i, at);
    else move(drag.i, Math.min(at > drag.i ? at - 1 : at, placed.length - 1));
    setDrag(null);
  };
  const over = (e) => e.preventDefault();

  return (
    <div class="parsons">
      <section class="pool" aria-label={t('parsons.blocks')} onDragOver={over} onDrop={(e) => drag?.from === 'program' && (e.preventDefault(), remove(drag.i), setDrag(null))}>
        <h4>{t('parsons.blocks')}</h4>
        {pool.length ? (
          <ul>
            {pool.map((b) => (
              <li key={b.i}>
                <button class="block" draggable onDragStart={() => setDrag({ from: 'pool', i: b.i })} onClick={() => add(b.i)} title={t('parsons.add')}>
                  <code style={!kidIndent && b.indent ? `padding-left:${b.indent * 2}ch` : undefined}>{b.text}</code>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p class="muted">{t('parsons.allUsed')}</p>
        )}
      </section>
      <section class="program" aria-label={t('parsons.program')} onDragOver={over} onDrop={dropAt(placed.length)}>
        <h4>{t('parsons.program')}</h4>
        {placed.length ? (
          <ol>
            {placed.map((p, i) => (
              <li key={`${p.b}-${i}`} class="placed" draggable onDragStart={() => setDrag({ from: 'program', i })} onDragOver={over} onDrop={dropAt(i)}>
                <code style={`padding-left:${indentOf(p) * 2}ch`}>
                  {indentOf(p) > 0 && <span class="guide" aria-hidden="true">{'·   '.repeat(indentOf(p))}</span>}
                  {blocks[p.b].text}
                </code>
                <span class="tools">
                  {kidIndent && (
                    <>
                      <button class="small" aria-label={t('parsons.outdent')} title={t('parsons.outdent')} disabled={!p.indent} onClick={() => indent(i, -1)}>⇤</button>
                      <button class="small" aria-label={t('parsons.indent')} title={t('parsons.indent')} disabled={(p.indent ?? 0) >= MAX_INDENT} onClick={() => indent(i, 1)}>⇥</button>
                    </>
                  )}
                  <button class="small" aria-label={t('parsons.up')} title={t('parsons.up')} disabled={i === 0} onClick={() => move(i, i - 1)}>↑</button>
                  <button class="small" aria-label={t('parsons.down')} title={t('parsons.down')} disabled={i === placed.length - 1} onClick={() => move(i, i + 1)}>↓</button>
                  <button class="small" aria-label={t('parsons.remove')} title={t('parsons.remove')} onClick={() => remove(i)}>✕</button>
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p class="muted drop-here">{t('parsons.empty')}</p>
        )}
        {kidIndent && <p class="muted small-note">{t('parsons.indentTip')}</p>}
      </section>
    </div>
  );
}

// ------------------------------------------------------------------------------------------ fill in the blanks

function FillTemplate({ template, values, setValues, onRun }) {
  const parts = splitTemplate(template);
  const set = (i, v) => setValues(parts.slice(1).map((_, j) => (j === i ? v.replace(/\n/g, '') : (values[j] ?? ''))), `blank${i}`);
  return (
    <pre class="fill-code" aria-label={t('fill.code')}>
      <code>
        {parts.map((p, i) => (
          <>
            {i > 0 && (
              <input
                class="blank"
                aria-label={t('fill.blank', { n: i })}
                spellcheck={false}
                autocomplete="off"
                autocapitalize="off"
                value={values[i - 1] ?? ''}
                style={`width:${Math.max(4, (values[i - 1] ?? '').length + 1)}ch`}
                onInput={(e) => set(i - 1, e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && onRun) {
                    e.preventDefault();
                    onRun();
                  }
                }}
              />
            )}
            {p}
          </>
        ))}
      </code>
    </pre>
  );
}

/** A challenge's helper modules, shown read-only above the code ("shapes.py"). */
export function HelperFiles({ files }) {
  if (!files || !Object.keys(files).length) return null;
  return (
    <div class="helper-files">
      {Object.entries(files).map(([name, text]) => (
        <figure class="helper-file">
          <figcaption>📄 {name}</figcaption>
          <pre>
            <code>{String(text).replace(/\n+$/, '')}</code>
          </pre>
        </figure>
      ))}
    </div>
  );
}
