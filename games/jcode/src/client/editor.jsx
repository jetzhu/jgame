// Code editor: CodeMirror 6 with Python highlighting, 4-space indents, Tab to indent, Ctrl/Cmd+Enter to run,
// and a highlighted error line that clears as soon as the learner edits.
//
// Above it, an edit bar for touch screens, where there is no Ctrl+Z and no Tab key: Undo, Redo, Indent,
// Unindent, and (on touch screens) the symbols Python needs, which an iPad keyboard hides on its second page.
// Buttons keep the editor focused, so the on-screen keyboard stays open.
// Smart quotes and full-width punctuation are swapped for plain ones as they are typed (see punct.js).
// Return always starts a new line: a suggestion is taken with Tab or a tap, so `nam` + Return never turns into
// `name` by surprise. A text-size control (A− / A+) is remembered in this browser.
import { useEffect, useRef, useState } from 'preact/hooks';
import { EditorView, basicSetup } from 'codemirror';
import { keymap, Decoration } from '@codemirror/view';
import { EditorState, StateField, StateEffect, Transaction, Prec, EditorSelection } from '@codemirror/state';
import { indentUnit, syntaxTree } from '@codemirror/language';
import { indentWithTab, undo, redo, undoDepth, redoDepth, indentMore, indentLess } from '@codemirror/commands';
import { insertBracket, autocompletion, acceptCompletion, closeCompletion, startCompletion, moveCompletionSelection } from '@codemirror/autocomplete';
import { python } from '@codemirror/lang-python';
import { oneDark } from '@codemirror/theme-one-dark';
import { t } from './i18n.js';
import { plainText, inTextAt } from './punct.js';

const setErrorLine = StateEffect.define();

const errorLineField = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    if (tr.docChanged) deco = Decoration.none;
    for (const e of tr.effects) {
      if (!e.is(setErrorLine)) continue;
      const n = e.value;
      deco =
        n && n >= 1 && n <= tr.state.doc.lines
          ? Decoration.set([Decoration.line({ class: 'cm-error-line' }).range(tr.state.doc.line(n).from)])
          : Decoration.none;
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

const kidTheme = EditorView.theme({
  '&': { fontSize: 'var(--code-size, 18px)', borderRadius: '10px', overflow: 'hidden' },
  '.cm-content': { fontFamily: 'var(--mono)', minHeight: '220px', padding: '10px 0' },
  '.cm-gutters': { fontFamily: 'var(--mono)' },
  '.cm-error-line': { backgroundColor: '#e0453a33', boxShadow: 'inset 3px 0 0 #e0453a' },
  '&.cm-focused': { outline: '2px solid var(--accent)' },
});

/** Put the cursor at the start of line n, scroll it into view and focus the code (keyboard opens to fix it). */
export function goToLine(view, n) {
  if (!view || !n) return;
  const line = view.state.doc.line(Math.max(1, Math.min(view.state.doc.lines, n)));
  const at = line.from + (line.text.length - line.text.trimStart().length);
  view.dispatch({ selection: EditorSelection.cursor(at), effects: EditorView.scrollIntoView(at, { y: 'center' }) });
  view.focus();
}

/** Type `s` at the cursor the way the keyboard would: ( and " get their closing partner, ) steps over one. */
function typeText(view, s) {
  const tr = s.length === 1 ? insertBracket(view.state, s) : null;
  view.dispatch(tr ?? view.state.update(view.state.replaceSelection(s), { scrollIntoView: true, userEvent: 'input.type' }));
}

// Rewrites the edit the editor is already making (rather than taking over the input), so the browser's own text
// input stays in step: an input handler that typed different text froze Chrome's EditContext input.
// Every swap is one character for one character, so the cursor stays where it is.
// Pasted text gets only its quotes fixed: a pasted program can hold Chinese commas inside its strings.
const plainPunctuation = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !tr.isUserEvent('input')) return tr;
  const pasted = tr.isUserEvent('input.paste') || tr.isUserEvent('input.drop');
  const tree = syntaxTree(tr.startState);
  const changes = [];
  let changed = false;
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    const text = inserted.toString();
    const fixed = text && plainText(text, pasted || inTextAt(tree, tr.startState.doc, fromA));
    if (fixed) changed = true;
    changes.push({ from: fromA, to: toA, insert: fixed || text });
  });
  if (!changed) return tr;
  return {
    changes,
    selection: tr.selection,
    effects: tr.effects,
    scrollIntoView: tr.scrollIntoView,
    annotations: Transaction.userEvent.of(tr.annotation(Transaction.userEvent)),
  };
});

// Suggestions: Tab or a tap takes one, Escape closes the list, and Return is left alone (a new line).
const completionKeys = [
  autocompletion({ defaultKeymap: false }),
  Prec.highest(
    keymap.of([
      { key: 'Tab', run: acceptCompletion },
      { key: 'Escape', run: closeCompletion },
      { key: 'ArrowDown', run: moveCompletionSelection(true) },
      { key: 'ArrowUp', run: moveCompletionSelection(false) },
      { key: 'Ctrl-Space', run: startCompletion },
    ]),
  ),
];

// ------------------------------------------------------------------------------------------ text size

export const CODE_SIZES = [14, 16, 18, 20, 22, 24, 28];
const SIZE_KEY = 'jcode.codeSize';
const sizeSubs = new Set();
let codeSize = (() => {
  try {
    const n = Number(localStorage.getItem(SIZE_KEY));
    return CODE_SIZES.includes(n) ? n : 18;
  } catch {
    return 18;
  }
})();
const applySize = () => globalThis.document?.documentElement.style.setProperty('--code-size', `${codeSize}px`);
applySize();

/** The code and output text size, shared by every editor on the page and remembered in this browser. */
export function useCodeSize() {
  const [n, setN] = useState(codeSize);
  useEffect(() => {
    sizeSubs.add(setN);
    return () => sizeSubs.delete(setN);
  }, []);
  const step = (d) => {
    const i = Math.max(0, Math.min(CODE_SIZES.length - 1, CODE_SIZES.indexOf(codeSize) + d));
    codeSize = CODE_SIZES[i];
    applySize();
    try {
      localStorage.setItem(SIZE_KEY, String(codeSize));
    } catch {
      /* not remembered */
    }
    sizeSubs.forEach((f) => f(codeSize));
  };
  return { size: n, smaller: () => step(-1), bigger: () => step(1), min: n <= CODE_SIZES[0], max: n >= CODE_SIZES.at(-1) };
}

const SYMBOLS = ['(', ')', '"', ':', '=', '[', ']', ',', "'", '+', '-', '*', '/', '<', '>', '#', '_'];

/**
 * The editor owns its text while the learner types: `value` sets the starting text, and later values are taken
 * only for read-only code or when `resetKey` changes (Start over). Taking every value would echo the learner's own
 * edits back late: a value from a few keystrokes ago replaced the newer text, which reported a change, and so on,
 * until the page froze.
 */
export function CodeEditor({ value, onChange, onRun, errorLine, label, readOnly = false, resetKey = 0, apiRef = null, tools = null }) {
  const host = useRef(null);
  const view = useRef(null);
  const handlers = useRef({ onChange, onRun });
  handlers.current = { onChange, onRun };
  const [hist, setHist] = useState({ undo: 0, redo: 0 });
  const size = useCodeSize();

  useEffect(() => {
    view.current = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        selection: { anchor: value.length }, // a symbol key pressed before tapping into the code adds at the end
        extensions: [
          keymap.of([
            { key: 'Mod-Enter', run: () => (handlers.current.onRun?.(), true) },
            { key: 'Shift-Enter', run: () => (handlers.current.onRun?.(), true) },
          ]),
          completionKeys,
          basicSetup,
          keymap.of([indentWithTab]),
          indentUnit.of('    '),
          EditorState.tabSize.of(4),
          python(),
          oneDark,
          kidTheme,
          errorLineField,
          plainPunctuation,
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
          // In the playground the Run bar stays at the bottom of the window over the code that reaches past it: keep
          // the line being typed above the bar when the editor scrolls the page to it.
          EditorView.scrollMargins.of((view) => {
            const bar = view.dom.closest('.split.side.fill')?.querySelector(':scope > .pane-a > .runbar');
            if (!bar) return null;
            const r = bar.getBoundingClientRect();
            return r.bottom >= innerHeight - 1 && r.top < innerHeight ? { bottom: r.height + 8 } : null;
          }),
          EditorView.contentAttributes.of({ 'aria-label': label || 'Python code', spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off' }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) handlers.current.onChange?.(u.state.doc.toString());
            const next = { undo: undoDepth(u.state), redo: redoDepth(u.state) };
            setHist((h) => (h.undo === next.undo && h.redo === next.redo ? h : next));
          }),
        ],
      }),
    });
    if (apiRef) apiRef.current = { goToLine: (n) => goToLine(view.current, n) };
    return () => {
      if (apiRef) apiRef.current = null;
      view.current.destroy();
    };
  }, []);

  // Start over: an ordinary edit, so Undo brings the old code back.
  const lastReset = useRef(resetKey);
  useEffect(() => {
    const v = view.current;
    const reset = resetKey !== lastReset.current;
    lastReset.current = resetKey;
    if (v && (readOnly || reset) && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
  }, [value, resetKey]);

  useEffect(() => {
    view.current?.dispatch({ effects: setErrorLine.of(errorLine ?? null) });
  }, [errorLine]);

  // Run an editor command from a button without taking the focus away from the code (the keyboard stays open).
  const keepFocus = (e) => e.preventDefault();
  const act = (fn) => () => {
    const v = view.current;
    if (!v) return;
    fn(v);
    if (!v.hasFocus && typeof matchMedia === 'function' && !matchMedia('(pointer: coarse)').matches) v.focus();
  };
  const tool = (cls, icon, text, fn, disabled = false) => (
    <button type="button" class={cls} disabled={disabled} onPointerDown={keepFocus} onMouseDown={keepFocus} onClick={act(fn)} aria-label={text} title={text}>
      <span aria-hidden="true">{icon}</span> <span class="tool-text">{text}</span>
    </button>
  );

  return (
    <div class={readOnly ? 'editor readonly' : 'editor'}>
      {readOnly && tools && (
        <div class="edit-tools" role="toolbar" aria-label={t('edit.tools')}>
          {tools}
        </div>
      )}
      {!readOnly && (
        <div class="edit-tools" role="toolbar" aria-label={t('edit.tools')}>
          <div class="tool-group">
            {tool('tool', '↶', t('edit.undo'), undo, !hist.undo)}
            {tool('tool', '↷', t('edit.redo'), redo, !hist.redo)}
            {tool('tool', '⇥', t('edit.indent'), indentMore)}
            {tool('tool', '⇤', t('edit.outdent'), indentLess)}
          </div>
          <div class="tool-group size-tools" role="group" aria-label={t('edit.size')}>
            <button type="button" class="tool" disabled={size.min} onPointerDown={keepFocus} onMouseDown={keepFocus} onClick={size.smaller} aria-label={t('edit.smaller')} title={t('edit.smaller')}>
              A<small>−</small>
            </button>
            <button type="button" class="tool" disabled={size.max} onPointerDown={keepFocus} onMouseDown={keepFocus} onClick={size.bigger} aria-label={t('edit.bigger')} title={t('edit.bigger')}>
              A<small>+</small>
            </button>
          </div>
          {tools}
          <div class="sym-keys" role="group" aria-label={t('edit.symbols')}>
            {SYMBOLS.map((s) => (
              <button type="button" class="sym" onPointerDown={keepFocus} onMouseDown={keepFocus} onClick={act((v) => (v.hasFocus || v.focus(), typeText(v, s)))} aria-label={s}>
                {s}
              </button>
            ))}
          </div>
        </div>
      )}
      <div ref={host} class="editor-host" />
    </div>
  );
}
