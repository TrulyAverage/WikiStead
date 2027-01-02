import { autocompletion } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, isolateHistory } from '@codemirror/commands'
import { css } from '@codemirror/lang-css'
import { markdown } from '@codemirror/lang-markdown'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { type Diagnostic, setDiagnostics } from '@codemirror/lint'
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search'
import { EditorState } from '@codemirror/state'
import {
  Decoration, drawSelection, EditorView, highlightActiveLine, highlightSpecialChars, keymap, lineNumbers, MatchDecorator, ViewPlugin, type ViewUpdate,
} from '@codemirror/view'
import { tags } from '@lezer/highlight'
import type { ElementRegistry } from '@wikistead/document'
import type { MarkupProblem } from '@wikistead/markup'
import { completeElements } from './completion.ts'

const colors = HighlightStyle.define([
  { tag: tags.heading, fontWeight: '700' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: tags.link, color: '#0b5394' },
  { tag: tags.url, color: '#0b5394' },
  { tag: tags.monospace, color: '#7a3e00' },
  { tag: tags.quote, color: '#4d666c' },
  { tag: [tags.className, tags.constant(tags.className), tags.labelName, tags.tagName], color: '#8a1c5b' },
  { tag: [tags.comment], color: '#4d666c', fontStyle: 'italic' },
  { tag: [tags.string, tags.color, tags.number, tags.unit], color: '#7a3e00' },
  { tag: [tags.keyword, tags.definitionKeyword, tags.modifier], color: '#0b5394' },
  { tag: [tags.processingInstruction, tags.contentSeparator], color: '#4d666c' },
])

/** Lines such as `:::box{color="blue"}`, which the Markdown colors do not know. */
const directives = new MatchDecorator({ regexp: /^\s*:{2,}.*$/g, decoration: Decoration.mark({ class: 'cm-directive' }) })
const directiveColors = ViewPlugin.fromClass(class {
  decorations
  constructor(view: EditorView) { this.decorations = directives.createDeco(view) }
  update(update: ViewUpdate) { this.decorations = directives.updateDeco(update, this.decorations) }
}, { decorations: (plugin) => plugin.decorations })

const look = EditorView.theme({
  '&': { border: '2px solid #17343b', backgroundColor: '#fff', color: '#17343b' },
  '&.cm-focused': { outline: '3px solid #b3122b', outlineOffset: '2px' },
  '.cm-scroller': { minHeight: '22rem', maxHeight: 'min(70vh, 60rem)', fontFamily: 'ui-monospace, "Cascadia Mono", Menlo, Consolas, monospace', fontSize: '15px', lineHeight: '1.6' },
  '.cm-content': { padding: '10px 0' },
  '.cm-line': { padding: '0 14px 0 10px' },
  '.cm-gutters': { backgroundColor: '#fff', color: '#4d666c', border: 'none' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: '#eef3f3' },
  '.cm-directive': { color: '#8a1c5b', fontWeight: '600' },
  '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': { backgroundColor: '#c9d3ee' },
  '@media (max-width: 560px)': { '.cm-lineNumbers': { display: 'none' }, '.cm-scroller': { fontSize: '16px' } },
})

export interface Editor {
  text(): string
  setText(text: string): void
  /** Takes over a changed text as one step that can be undone. The cursor stays where it is. */
  update(text: string): void
  /** The line with the cursor, counted from 1. */
  line(): number
  /** Marks places in the text. A hint is less than a mistake. */
  show(problems: (MarkupProblem & { hint?: boolean })[]): void
  goTo(line: number, column: number): void
  /** Puts text around the selection, or around a word to replace if nothing is selected. */
  wrap(before: string, after: string, placeholder: string): void
  /** Adds something at the start of each selected line. */
  prefix(mark: string): void
  /** Adds paragraphs or elements below the current line. `quiet` leaves the cursor and the focus where they are. */
  insertBlock(markup: string, options?: { quiet?: boolean }): void
  insert(text: string): void
  focus(): void
  destroy(): void
}

/** Starts the code editor. It lives in a shadow root, where it may add its styles under the security policy. */
export function createEditor(host: HTMLElement, options: { text: string; label: string; describedBy: string; language?: 'css'; registry?: ElementRegistry; changed(): void; image?(file: File): void }): Editor {
  const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
  /** Takes over if someone pastes or drops an image. Text that comes along, as from a spreadsheet, wins. */
  const takeImage = (data: DataTransfer | null) => {
    const image = [...data?.files ?? []].find(({ type }) => type.startsWith('image/'))
    if (!image || !options.image || data!.types.includes('text/plain')) return false
    options.image(image)
    return true
  }
  const state = (text: string) => EditorState.create({
    doc: text,
    extensions: [
      lineNumbers(), highlightSpecialChars(), history(), drawSelection(), highlightActiveLine(), highlightSelectionMatches(),
      EditorView.lineWrapping, ...(options.language === 'css' ? [css()] : [markdown({ completeHTMLTags: false }), directiveColors]), syntaxHighlighting(colors), look,
      ...(options.registry ? [autocompletion({ override: [completeElements(options.registry)], icons: false })] : []),
      // Tab is left alone, so that people who use the keyboard can get out again.
      keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
      EditorView.contentAttributes.of({ tabindex: '0', 'aria-label': options.label, 'aria-description': options.describedBy, ...(options.language ? { spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off' } : { spellcheck: 'true', autocorrect: 'on', autocapitalize: 'sentences' }) }),
      EditorView.domEventHandlers({
        paste: (event) => takeImage(event.clipboardData),
        drop(event, view) {
          const anchor = view.posAtCoords({ x: event.clientX, y: event.clientY })
          if (!takeImage(event.dataTransfer)) return false
          event.preventDefault()
          if (anchor !== null) view.dispatch({ selection: { anchor } })
          return true
        },
      }),
      EditorView.updateListener.of((update) => { if (update.docChanged) options.changed() }),
    ],
  })
  const view = new EditorView({ state: state(options.text), parent: root, root })

  const replace = (from: number, to: number, insert: string, anchor: number, head = anchor) => {
    view.dispatch({ changes: { from, to, insert }, selection: { anchor, head }, scrollIntoView: true, userEvent: 'input' })
    view.focus()
  }
  return {
    text: () => view.state.doc.toString(),
    setText: (text) => view.setState(state(text)),
    update(text) {
      const before = view.state.doc.toString()
      const most = Math.min(before.length, text.length)
      let start = 0
      while (start < most && before[start] === text[start]) start++
      let same = 0
      while (same < most - start && before[before.length - 1 - same] === text[text.length - 1 - same]) same++
      if (before !== text) view.dispatch({ changes: { from: start, to: before.length - same, insert: text.slice(start, text.length - same) }, annotations: isolateHistory.of('full') })
    },
    line: () => view.state.doc.lineAt(view.state.selection.main.head).number,
    show(problems) {
      const { doc } = view.state
      const diagnostics = problems.map(({ line, column, message, hint }): Diagnostic => {
        const { from, to } = doc.line(Math.min(line, doc.lines))
        return { from: Math.min(from + column - 1, to), to, severity: hint ? 'warning' : 'error', message }
      })
      view.dispatch(setDiagnostics(view.state, diagnostics.sort((a, b) => a.from - b.from)))
    },
    goTo(line, column) {
      const { from, to } = view.state.doc.line(Math.min(line, view.state.doc.lines))
      view.dispatch({ selection: { anchor: Math.min(from + column - 1, to) }, effects: EditorView.scrollIntoView(from, { y: 'center' }) })
      view.focus()
    },
    wrap(before, after, placeholder) {
      const { from, to } = view.state.selection.main
      const inner = view.state.sliceDoc(from, to) || placeholder
      replace(from, to, before + inner + after, from + before.length, from + before.length + inner.length)
    },
    prefix(mark) {
      const { doc, selection: { main } } = view.state
      const from = doc.lineAt(main.from).from
      const { to } = doc.lineAt(main.to)
      const lines = doc.sliceString(from, to).split('\n').map((line) => mark + line).join('\n')
      replace(from, to, lines, from + lines.length)
    },
    insertBlock(markup, { quiet = false } = {}) {
      const { doc, selection: { main } } = view.state
      const line = doc.lineAt(main.to)
      const next = line.number < doc.lines ? doc.line(line.number + 1).text : ''
      const above = line.text.trim() ? '\n\n' : line.number > 1 && doc.line(line.number - 1).text.trim() ? '\n' : ''
      const insert = `${above}${markup}\n${next.trim() ? '\n' : ''}`
      if (quiet) view.dispatch({ changes: { from: line.to, insert }, userEvent: 'input' })
      else replace(line.to, line.to, insert, line.to + above.length + markup.length)
    },
    insert(text) {
      const { from, to } = view.state.selection.main
      replace(from, to, text, from + text.length)
    },
    focus: () => view.focus(),
    destroy: () => view.destroy(),
  }
}
