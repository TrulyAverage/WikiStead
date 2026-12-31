import { closeHistory, redo, undo } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import type { Node } from 'prosemirror-model'
import { type Command, EditorState, NodeSelection, type Transaction } from 'prosemirror-state'
import { StepMap } from 'prosemirror-transform'
import { EditorView } from 'prosemirror-view'
import type { Assets } from './assets.ts'
import { clipboard } from './clipboard.ts'
import { insertElement, toggleMark } from './commands.ts'
import { linkView } from './views.ts'

export interface NoteEditor {
  readonly view: EditorView
  /** Takes over what changed in the page, such as an undone step. */
  update(): void
  destroy(): void
}

/**
 * Edits the text of the selected footnote. Its changes become changes of the page, so both share what can be undone.
 * `changed` is called after every change and movement of the cursor.
 */
export function createNoteEditor(host: HTMLElement, outer: EditorView, assets: Assets, options: { label: string; changed(): void; link(): void; notice(text: string): void }): NoteEditor {
  const selected = (): { node: Node; position: number } | null => {
    const { selection } = outer.state
    return selection instanceof NodeSelection && selection.node.type.name === 'footnote' ? { node: selection.node, position: selection.from } : null
  }
  const onPage = (command: Command): Command => () => command(outer.state, outer.dispatch)
  let started = false
  const clips = clipboard(options)
  const view = new EditorView({ mount: host.appendChild(document.createElement('div')) }, {
    state: EditorState.create({
      doc: selected()!.node,
      plugins: [keymap({
        'Mod-z': onPage(undo), 'Mod-Shift-z': onPage(redo), 'Mod-y': onPage(redo),
        'Mod-b': toggleMark('bold'), 'Mod-i': toggleMark('italic'), 'Mod-e': toggleMark('code'),
        'Mod-k': () => {
          options.link()
          return true
        },
        'Shift-Enter': insertElement('break'),
        // A footnote is one paragraph.
        Enter: () => true,
      })],
    }),
    attributes: { class: 'ws-page ws-note-text', role: 'textbox', 'aria-multiline': 'true', 'aria-label': options.label, spellcheck: 'true' },
    markViews: { linkMark: (mark) => linkView(mark, assets) },
    handleDOMEvents: {
      copy: clips.copy,
      cut: clips.cut,
      paste: clips.paste,
      keydown(_, event) {
        clips.keydown(event)
        return false
      },
      click: (_, event) => {
        if ((event.target as Element).closest('a')) event.preventDefault()
        return false
      },
    },
    dispatchTransaction(tr: Transaction) {
      const { state, transactions } = view.state.applyTransaction(tr)
      view.updateState(state)
      const place = selected()
      if (!tr.getMeta('fromPage') && place) {
        const change = outer.state.tr
        const offset = StepMap.offset(place.position + 1)
        for (const { steps } of transactions) for (const step of steps) change.step(step.map(offset)!)
        if (change.docChanged) {
          // Undo first takes back the text, and only then what was done to the page before.
          outer.dispatch(started && !tr.getMeta('alone') ? change : closeHistory(change))
          started = true
        }
      }
      options.changed()
    },
  })
  return {
    view,
    update() {
      const node = selected()?.node
      if (!node || node.eq(view.state.doc)) return
      const { doc } = view.state
      const start = node.content.findDiffStart(doc.content)
      if (start === null) return
      let { a, b } = node.content.findDiffEnd(doc.content)!
      const overlap = start - Math.min(a, b)
      if (overlap > 0) {
        a += overlap
        b += overlap
      }
      view.dispatch(view.state.tr.replace(start, b, node.slice(start, a)).setMeta('fromPage', true))
    },
    destroy: () => view.destroy(),
  }
}
