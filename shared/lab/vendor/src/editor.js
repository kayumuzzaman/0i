// Source of shared/lab/vendor/editor.js. Rebuild: see shared/lab/vendor/README.md
import { EditorState, Compartment } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, highlightSpecialChars } from '@codemirror/view';
import { history, historyKeymap, defaultKeymap, indentWithTab } from '@codemirror/commands';
import { syntaxHighlighting, HighlightStyle, indentOnInput, bracketMatching, indentUnit } from '@codemirror/language';
import { javascript } from '@codemirror/lang-javascript';
import { sql, PostgreSQL } from '@codemirror/lang-sql';
import { json } from '@codemirror/lang-json';
import { tags as t } from '@lezer/highlight';

const colors = HighlightStyle.define([
  { tag: [t.comment, t.meta], color: 'var(--syn-comment)', fontStyle: 'italic' },
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.definitionKeyword], color: 'var(--syn-keyword)' },
  { tag: [t.string, t.special(t.string), t.regexp], color: 'var(--syn-string)' },
  { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--syn-number)' },
  { tag: [t.typeName, t.className, t.namespace], color: 'var(--syn-type)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName))], color: 'var(--syn-function)' },
  { tag: [t.punctuation, t.bracket, t.operator], color: 'var(--syn-punct)' },
]);
const look = EditorView.theme({
  '&': { color: 'var(--syn-plain)', backgroundColor: 'var(--code-bg)', fontSize: 'var(--t-s)' },
  '&.cm-focused': { outline: '2px solid var(--link)', outlineOffset: '1px' },
  '.cm-scroller': { fontFamily: 'var(--f-ui)', lineHeight: '1.6', maxHeight: '34rem' },
  '.cm-content': { caretColor: 'var(--ink)', padding: '10px 0', minHeight: '4.5rem' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--ink)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': { backgroundColor: 'var(--callout-rule)' },
  '.cm-gutters': { backgroundColor: 'var(--code-bg)', color: 'var(--soft)', border: 'none', borderRight: '1px solid var(--code-rule)' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'transparent' },
  '&.cm-focused .cm-activeLine, &.cm-focused .cm-activeLineGutter': { backgroundColor: 'color-mix(in srgb, var(--card) 60%, transparent)' },
  '&.cm-focused .cm-matchingBracket': { backgroundColor: 'var(--callout-rule)', outline: 'none' },
});
const langs = { ts: () => javascript({ typescript: true }), js: () => javascript(), sql: () => sql({ dialect: PostgreSQL, upperCaseKeywords: true }), json: () => json() };

export function createEditor({ parent, doc, lang, label, onChange, onRun }) {
  const wrap = new Compartment();
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc,
      extensions: [
        lineNumbers(), highlightActiveLineGutter(), highlightActiveLine(), highlightSpecialChars(), history(), drawSelection(),
        indentOnInput(), bracketMatching(), indentUnit.of('  '), EditorState.tabSize.of(2),
        syntaxHighlighting(colors), look, wrap.of(lang === 'ts' || lang === 'js' ? [] : EditorView.lineWrapping),
        langs[lang] ? langs[lang]() : [],
        EditorView.contentAttributes.of({ 'aria-label': `${label}. Press Escape, then Tab, to leave the editor.`, spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off' }),
        keymap.of([{ key: 'Mod-Enter', run: () => { onRun(); return true; } }, ...defaultKeymap, ...historyKeymap, indentWithTab]),
        EditorView.updateListener.of((u) => { if (u.docChanged) onChange(u.state.doc.toString()); }),
      ],
    }),
  });
  return {
    get: () => view.state.doc.toString(),
    set: (text) => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }),
    focus: () => view.focus(),
    goto(line) { const l = view.state.doc.line(Math.min(Math.max(line, 1), view.state.doc.lines)); view.dispatch({ selection: { anchor: l.from }, scrollIntoView: true }); view.focus(); },
  };
}
