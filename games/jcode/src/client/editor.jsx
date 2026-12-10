// Code editor: CodeMirror 6 with Python highlighting, 4-space indents, Tab to indent, Ctrl/Cmd+Enter to run,
// and a highlighted error line that clears as soon as the learner edits.
import { useEffect, useRef } from 'preact/hooks';
import { EditorView, basicSetup } from 'codemirror';
import { keymap, Decoration } from '@codemirror/view';
import { EditorState, StateField, StateEffect } from '@codemirror/state';
import { indentUnit } from '@codemirror/language';
import { indentWithTab } from '@codemirror/commands';
import { python } from '@codemirror/lang-python';
import { oneDark } from '@codemirror/theme-one-dark';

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
  '&': { fontSize: '18px', borderRadius: '10px', overflow: 'hidden' },
  '.cm-content': { fontFamily: 'var(--mono)', minHeight: '220px', padding: '10px 0' },
  '.cm-gutters': { fontFamily: 'var(--mono)' },
  '.cm-error-line': { backgroundColor: '#e0453a33', boxShadow: 'inset 3px 0 0 #e0453a' },
  '&.cm-focused': { outline: '2px solid var(--accent)' },
});

export function CodeEditor({ value, onChange, onRun, errorLine, label, readOnly = false }) {
  const host = useRef(null);
  const view = useRef(null);
  const handlers = useRef({ onChange, onRun });
  handlers.current = { onChange, onRun };

  useEffect(() => {
    view.current = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          keymap.of([
            { key: 'Mod-Enter', run: () => (handlers.current.onRun?.(), true) },
            { key: 'Shift-Enter', run: () => (handlers.current.onRun?.(), true) },
          ]),
          basicSetup,
          keymap.of([indentWithTab]),
          indentUnit.of('    '),
          EditorState.tabSize.of(4),
          python(),
          oneDark,
          kidTheme,
          errorLineField,
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
          EditorView.contentAttributes.of({ 'aria-label': label || 'Python code', spellcheck: 'false', autocapitalize: 'off' }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) handlers.current.onChange?.(u.state.doc.toString());
          }),
        ],
      }),
    });
    return () => view.current.destroy();
  }, []);

  // Replace the text when the parent changes it (Reset, switching challenges), not on every keystroke.
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
  }, [value]);

  useEffect(() => {
    view.current?.dispatch({ effects: setErrorLine.of(errorLine ?? null) });
  }, [errorLine]);

  return <div class={readOnly ? 'editor readonly' : 'editor'} ref={host} />;
}
