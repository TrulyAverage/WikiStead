import { type ElementRegistry, typeOfOwn } from '@wikistead/document'
import { type Command, type EditorState, Plugin, PluginKey, TextSelection } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'
import { insertElement, setBlock, toggleList } from './commands.ts'

export interface Entry {
  name: string
  /** What an element that the wiki made itself is for. */
  about?: string
  own?: true
  /** Missing if someone has to choose an image first. */
  command?: Command
  image?: 'image' | 'gallery'
}

/** Elements that are part of others or have a place elsewhere. */
const LEFT_OUT = ['paragraph', 'heading', 'list', 'image', 'gallery', 'break']

/** Everything the menu "Add" offers. Boxes and columns come first, because people look for them here. Those of the wiki come last. */
export function elementEntries(registry: ElementRegistry): Entry[] {
  return [
    ...registry.all()
      .filter(({ type, placement }) => placement !== 'child' && !LEFT_OUT.includes(type))
      .sort((a, b) => Number(a.group === 'text') - Number(b.group === 'text'))
      .map(({ type, label }): Entry => ({ name: label, command: insertElement(type) })),
    { name: registry.get('gallery')!.label, image: 'gallery' },
    ...registry.own().map(({ name, label, about }): Entry => ({ name: label, about, own: true, command: insertElement(typeOfOwn(name)) })),
  ]
}

/** What `/` offers. */
export const allEntries = (registry: ElementRegistry): Entry[] => [
  ...[2, 3, 4].map((level): Entry => ({ name: `Heading ${level}`, command: setBlock('heading', { level }) })),
  { name: 'List', command: toggleList(false) },
  { name: 'Numbered list', command: toggleList(true) },
  { name: 'Image', image: 'image' },
  ...elementEntries(registry),
]

export interface InsertMenu {
  entries: Entry[]
  active: number
  /** Where the text it belongs to is in the window. */
  place: { left: number; top: number; bottom: number }
  choose(index: number): void
}

interface Open {
  from: number
  /** Whether a slash opened it, which is then part of the text. */
  slash: boolean
  entries: Entry[]
  active: number
}

const key = new PluginKey<Open | null>('insertMenu')
/** Changes made by one choice are undone together. */
let choices = -1_000_000

export const entryId = (index: number) => `insert-entry-${index}`

/** Opens the menu at the cursor without a slash, for people who tap. */
export const openInsertMenu: Command = (state, dispatch) => {
  if (!state.selection.empty || state.selection.$from.parent.type.name !== 'paragraph') return false
  dispatch?.(state.tr.setMeta(key, { open: { from: state.selection.from, slash: false } }))
  return true
}

export function insertMenu(registry: ElementRegistry, options: { menu(menu: InsertMenu | null): void; pick(kind: 'image' | 'gallery'): void }): Plugin {
  const all = allEntries(registry)

  const matching = (state: EditorState, { from, slash }: Pick<Open, 'from' | 'slash'>): Entry[] => {
    const { selection } = state
    const start = from + Number(slash)
    if (!(selection instanceof TextSelection) || !selection.empty || selection.from < start || !selection.$from.sameParent(state.doc.resolve(from))) return []
    if (slash && state.doc.textBetween(from, start) !== '/') return []
    const text = state.doc.textBetween(start, selection.from, ' ', ' ').toLowerCase()
    if (text === '') return all
    const starts = ({ name }: Entry) => name.toLowerCase().startsWith(text)
    const found = all.filter(({ name }) => starts({ name }) || name.toLowerCase().split(' ').some((_, index, words) => words.slice(index).join(' ').startsWith(text)))
    return found.sort((a, b) => Number(a.own ?? false) - Number(b.own ?? false) || Number(starts(b)) - Number(starts(a)))
  }

  function choose(view: EditorView, index: number): void {
    const open = key.getState(view.state)
    const entry = open?.entries[index]
    if (!open || !entry) return
    const together = choices--
    view.dispatch(view.state.tr.delete(open.from, view.state.selection.from).setMeta(key, { close: true }).setMeta('composition', together))
    if (entry.command) entry.command(view.state, (tr) => view.dispatch(tr.setMeta('composition', together)), view)
    view.focus()
    if (entry.image) options.pick(entry.image)
  }

  return new Plugin<Open | null>({
    key,
    state: {
      init: () => null,
      apply(tr, before, _, state) {
        const meta = tr.getMeta(key) as { open?: Pick<Open, 'from' | 'slash'>; close?: true; active?: number } | undefined
        if (meta?.close) return null
        if (meta?.active !== undefined) return before && { ...before, active: meta.active }
        const base = meta?.open ?? (before && { ...before, from: tr.mapping.map(before.from, -1) })
        if (!base) return null
        if (before && !meta && !tr.docChanged && !tr.selectionSet) return before
        const entries = matching(state, base)
        return entries.length > 0 ? { from: base.from, slash: base.slash, entries, active: 0 } : null
      },
    },
    props: {
      handleTextInput(view, from, to, text) {
        if (text !== '/' || view.composing || from !== to) return false
        const { $from } = view.state.selection
        if ($from.parent.type.name !== 'paragraph') return false
        const before = $from.parent.textBetween(0, $from.parentOffset, ' ', ' ')
        if (before !== '' && !/\s$/.test(before)) return false
        view.dispatch(view.state.tr.insertText('/').setMeta(key, { open: { from, slash: true } }))
        return true
      },
      handleKeyDown(view, event) {
        const open = key.getState(view.state)
        if (!open || view.composing || event.isComposing) return false
        const go = (active: number) => view.dispatch(view.state.tr.setMeta(key, { active: (active + open.entries.length) % open.entries.length }))
        if (event.key === 'ArrowDown') go(open.active + 1)
        else if (event.key === 'ArrowUp') go(open.active - 1)
        else if (event.key === 'Enter') choose(view, open.active)
        else if (event.key === 'Escape') view.dispatch(view.state.tr.setMeta(key, { close: true }))
        else return false
        return true
      },
      handleDOMEvents: {
        blur: (view) => {
          if (key.getState(view.state)) view.dispatch(view.state.tr.setMeta(key, { close: true }))
          return false
        },
      },
      attributes(state): Record<string, string> {
        const open = key.getState(state)
        return open ? { 'aria-controls': 'insert-menu', 'aria-activedescendant': entryId(open.active) } : {}
      },
    },
    view: () => ({
      update(view, before) {
        const open = key.getState(view.state)
        if (open === key.getState(before)) return
        options.menu(open ? { entries: open.entries, active: open.active, place: view.coordsAtPos(open.from), choose: (index) => choose(view, index) } : null)
      },
      destroy: () => options.menu(null),
    }),
  })
}
