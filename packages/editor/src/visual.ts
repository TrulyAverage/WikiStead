import { coreRegistry, type ElementRegistry, type PageDocument, type Settings } from '@wikistead/document'
import { dropCursor } from 'prosemirror-dropcursor'
import { gapCursor } from 'prosemirror-gapcursor'
import { closeHistory, history } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import type { Node, Schema } from 'prosemirror-model'
import { type Command, EditorState, NodeSelection, Plugin, Selection, TextSelection, type Transaction } from 'prosemirror-state'
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view'
import { Assets, type Ask } from './assets.ts'
import { clipboard } from './clipboard.ts'
import { currentElement, describeMove, elementsAround, moveElement } from './commands.ts'
import { type FromEditor, fromEditor, toEditor } from './convert.ts'
import { handle } from './handle.ts'
import type { OwnOptions } from './own-view.ts'
import { addBelow, KEYS, textIn } from './keys.ts'
import { createSchema, isOwn, settingsIn } from './schema.ts'
import { keepShape } from './shape.ts'
import { insertMenu, type InsertMenu } from './insert-menu.ts'
import { clearCells } from './tables.ts'
import { typing } from './typing.ts'
import { overview, tabs, views } from './views.ts'

export { createNoteEditor, type NoteEditor } from './note.ts'
export { allEntries, elementEntries, type Entry, entryId, type InsertMenu, openInsertMenu } from './insert-menu.ts'
export type { Assets, LookUp, Picture } from './assets.ts'

export interface SelectedElement {
  type: string
  label: string
  position: number
  settings: Settings
}

export interface VisualOptions extends Partial<OwnOptions> {
  /** The elements there are. Without it, only the built-in ones. */
  registry?: ElementRegistry
  document: PageDocument
  label: string
  describedBy: string
  lookUp: Ask
  /** Called after every change of the page. */
  changed(): void
  /**
   * Called with the elements around the cursor, outermost first, when they or the page change. `chosen` says that the
   * last one is selected itself, and the cursor is not just in its text.
   */
  selected(elements: SelectedElement[], chosen: boolean): void
  /** Someone wants to change a title, which is a setting. */
  title(): void
  /** Someone wants to write the text of the selected footnote. */
  note(): void
  /** Someone wants to add or change a link. */
  link(): void
  /** Tells people who cannot see the page what happened. */
  say(text: string): void
  /** Something the person should know, such as that a pasted image was left out. */
  notice(text: string): void
  /** The list that `/` opens has to be shown, changed or closed. */
  menu(menu: InsertMenu | null): void
  /** They want an image or gallery and have to choose the image. */
  pick(kind: 'image' | 'gallery'): void
  /** Someone pasted or dropped an image. */
  image(file: File): void
}

export interface VisualEditor {
  document(): PageDocument
  /** Replaces the page as one step that can be undone. `select` is the path of the element to go to. */
  setDocument(document: PageDocument, select?: number[]): void
  selectedPath(): number[]
  select(path: number[]): void
  /** Goes to the end of the page. `add` is written there, such as a space that was typed before the editor opened. */
  selectEnd(add?: string): void
  /** Goes to an element by its position, as in `SelectedElement`. */
  selectAt(position: number): void
  run(command: Command): boolean
  /**
   * Runs a command that comes from a field outside the page, so the field keeps the focus. Changes with the same name
   * that follow each other are undone together.
   */
  runQuietly(command: Command, name?: number): boolean
  can(command: Command): boolean
  /** Moves the current element, or the one at a position, and says where it went. */
  move(direction: 'up' | 'down', position?: number): void
  readonly view: EditorView
  /** Remembers the element at a position for something that takes a while. The result tells where it is then, or null if it is gone. */
  follow(position: number): () => number | null
  /** Pictures and links the page refers to. */
  readonly assets: Assets
  /** Shows an element above something that covers the bottom of the window. */
  reveal(position: number, covered: number): void
  focus(): void
  destroy(): void
}

/** The last paragraph is a place to go on writing, even below a box. It disappears when the page is saved. */
function trailingParagraph(): Plugin {
  return new Plugin({
    appendTransaction: (transactions, _, { doc, tr, schema }) =>
      (transactions.some(({ docChanged }) => docChanged) && !endsWithText(doc) ? tr.insert(doc.content.size, schema.nodes.paragraph!.create()) : null),
  })
}
const endsWithText = (doc: Node) => doc.lastChild?.type.name === 'paragraph'
const withTrailing = (doc: Node) => (endsWithText(doc) ? doc : doc.copy(doc.content.addToEnd(doc.type.schema.nodes.paragraph!.create())))

/** Marks empty paragraphs and the first row of tables. */
const hints = new Plugin({
  props: {
    decorations({ doc, selection }) {
      const found: Decoration[] = []
      const { $from, empty } = selection
      if (empty && $from.parent.type.name === 'paragraph' && $from.parent.content.size === 0) {
        found.push(Decoration.node($from.before(), $from.after(), { class: 'ws-empty', 'data-hint': 'Type / to add something' }))
      }
      doc.descendants((node, position) => {
        if (node.type.name === 'table') {
          node.firstChild!.forEach((cell, offset) => found.push(Decoration.node(position + 2 + offset, position + 2 + offset + cell.nodeSize, { class: 'ws-head', role: 'columnheader' })))
        }
        return !node.inlineContent
      })
      return DecorationSet.create(doc, found)
    },
  },
})

/** Typing with an element selected would replace it. The text goes into the element instead, or below it. */
const typeInside = new Plugin({
  props: {
    handleTextInput(view, _, __, text) {
      if (!leaveNodeSelection(view) && !clearCells(view.state, view.dispatch)) return false
      view.dispatch(view.state.tr.insertText(text))
      return true
    },
    handleDOMEvents: {
      compositionstart: (view) => {
        if (!clearCells(view.state, view.dispatch)) leaveNodeSelection(view)
        return false
      },
    },
  },
})

function leaveNodeSelection(view: EditorView): boolean {
  const { selection } = view.state
  if (!(selection instanceof NodeSelection)) return false
  const place = textIn(selection)
  if (place) view.dispatch(view.state.tr.setSelection(place))
  else if (selection.node.isInline) view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, selection.to)))
  else addBelow(view.state, view.dispatch)
  return true
}

/** Starts the visual editor inside an element. */
export function createVisualEditor(host: HTMLElement, options: VisualOptions): VisualEditor {
  const { registry = coreRegistry, template = () => null, drawn = () => {} } = options
  const schema: Schema = createSchema(registry)
  const assets = new Assets(options.lookUp)
  const live: Parameters<typeof views>[1] = new Set()
  let cached: { doc: Node; result: FromEditor } | null = null
  const read = (): FromEditor => {
    if (cached?.doc !== view.state.doc) cached = { doc: view.state.doc, result: fromEditor(view.state.doc) }
    return cached.result
  }
  const selected = () => options.selected(elementsAround(view.state).map(({ type, position }) => ({
    type, position, label: registry.get(type)!.label, settings: settingsIn(view.state.doc.nodeAt(position)!),
  })), view.state.selection instanceof NodeSelection)
  const clips = clipboard(options)
  /** One at a time, because only one image can be on its way. */
  let followed: { position: number | null } | null = null
  const move = (direction: 'up' | 'down', at?: number): Command => (state, dispatch) => {
    const position = at ?? currentElement(state)
    if (position === null) return false
    return moveElement(direction, position)(state, dispatch && ((tr) => {
      dispatch(tr)
      options.say(describeMove(state, view.state, position))
    }))
  }

  const view = new EditorView({ mount: host.appendChild(document.createElement('div')) }, {
    state: EditorState.create({
      doc: withTrailing(toEditor(options.document, schema)),
      plugins: [insertMenu(registry, options), typeInside, ...typing(schema), keymap({
        ...KEYS,
        'Mod-k': () => {
          options.link()
          return true
        },
        'Alt-Shift-ArrowUp': move('up'),
        'Alt-Shift-ArrowDown': move('down'),
      }), history(), keepShape(), trailingParagraph(), tabs(), hints, overview(live), dropCursor({ class: 'ws-drop', color: false, width: 4 }), gapCursor(), handle((before, after, position) => options.say(describeMove(before, after, position)))],
    }),
    ...views(assets, live, { template, drawn }),
    attributes: { class: 'ws-page editing', role: 'textbox', 'aria-multiline': 'true', 'aria-label': options.label, 'aria-description': options.describedBy, spellcheck: 'true' },
    dispatchTransaction(tr: Transaction) {
      const before = view.state
      const { state, transactions } = before.applyTransaction(tr)
      view.updateState(state)
      for (const { mapping } of transactions) {
        if (!followed || followed.position === null) break
        const { pos, deletedAfter } = mapping.mapResult(followed.position, 1)
        followed.position = deletedAfter ? null : pos
      }
      if (tr.docChanged) options.changed()
      // After the command is done, which gives the focus back to the page.
      if (tr.getMeta('added') === 'footnote') setTimeout(options.note)
      if (tr.docChanged || !before.selection.eq(view.state.selection)) selected()
    },
    handleDrop(view, event, _, moved) {
      if (moved || !event.dataTransfer) return false
      const place = view.posAtCoords({ left: event.clientX, top: event.clientY })
      if (place) view.dispatch(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(place.pos))))
      return clips.drop(view, event.dataTransfer)
    },
    handleKeyDown(view, event) {
      const { selection } = view.state
      if (event.key === 'Enter' && selection instanceof NodeSelection && selection.node.type.name === 'footnote') {
        options.note()
        return true
      }
      return false
    },
    handleClickOn(view, _, node, position, event, direct) {
      const target = event.target as Element
      // Beside the content there is nothing to put the cursor into.
      if (direct && isOwn(node)) {
        view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, position)))
        return true
      }
      if (direct && node.type.name === 'footnote') {
        view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, position)))
        options.note()
        return true
      }
      if (direct && (target.classList.contains('ws-title') || target.closest('summary')) && 'title' in settingsIn(node)) {
        view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, position)))
        options.title()
        return true
      }
      return false
    },
    handleDOMEvents: {
      copy: clips.copy,
      cut: clips.cut,
      paste: clips.paste,
      keydown(_, event) {
        clips.keydown(event)
        return false
      },
      dragstart(_, event) {
        // Selected text can be dragged. Elements have their handle, which knows where they fit.
        if (event.target instanceof Element) event.preventDefault()
        return event.target instanceof Element
      },
      mousedown(view, event) {
        // A line is too thin for the library to notice that it was meant.
        if (!(event.target instanceof HTMLHRElement)) return false
        event.preventDefault()
        view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, view.posAtDOM(event.target, 0))))
        view.focus()
        return true
      },
      click: (_, event) => {
        // Links are changed here, and sections stay open.
        if ((event.target as Element).closest('a, summary')) event.preventDefault()
        return false
      },
    },
  })

  // With an image selected, browsers send these to the body, although the text has the focus.
  const outside = new AbortController()
  for (const type of ['copy', 'cut', 'paste'] as const) {
    document.addEventListener(type, (event) => {
      if (document.activeElement === view.dom && !view.dom.contains(event.target as Element)) clips[type](view, event)
    }, { signal: outside.signal })
  }

  /** The cursor in the text of an element, or the element itself if it has none. */
  const placeAt = (doc: Node, position: number): Selection => {
    const node = NodeSelection.create(doc, position)
    return textIn(node) ?? node
  }

  const editor: VisualEditor = {
    view,
    assets,
    reveal(position, covered) {
      const dom = view.nodeDOM(position)
      if (!(dom instanceof HTMLElement)) return
      const { top, bottom } = dom.getBoundingClientRect()
      const free = window.innerHeight - covered
      const high = 72
      if (top >= high && bottom <= free) return
      window.scrollBy({ top: bottom - top > free - high ? top - high : top - high - (free - high - (bottom - top)) / 2 })
    },
    document: () => read().document,
    setDocument(document, select) {
      let { tr } = view.state
      if (JSON.stringify(document) !== JSON.stringify(read().document)) {
        const target = withTrailing(toEditor(document, schema))
        tr = replaceDifference(view.state, target)
        closeHistory(tr)
      }
      view.dispatch(tr)
      if (select) editor.select(select)
    },
    selectedPath: () => read().pathAt(view.state.selection.from),
    select(path) {
      const position = path.length > 0 ? read().positionOf(path) : null
      if (position !== null) view.dispatch(view.state.tr.setSelection(placeAt(view.state.doc, position)).scrollIntoView())
    },
    selectEnd(add = '') {
      const { tr } = view.state
      tr.setSelection(Selection.atEnd(tr.doc))
      view.dispatch((add ? tr.insertText(add) : tr).scrollIntoView())
    },
    selectAt(position) {
      view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, position)).scrollIntoView())
    },
    run(command) {
      const done = command(view.state, view.dispatch, view)
      view.focus()
      return done
    },
    runQuietly: (command, name) => command(view.state, (tr) => view.dispatch(name === undefined ? tr : tr.setMeta('composition', name)), view),
    move(direction, position) {
      editor.run(move(direction, position))
    },
    follow(position) {
      const mine: { position: number | null } = { position }
      followed = mine
      return () => mine.position
    },
    can: (command) => command(view.state),
    focus: () => view.focus(),
    destroy() {
      outside.abort()
      assets.close()
      view.destroy()
    },
  }
  selected()
  return editor
}

/** Replaces only what differs, so that the cursor and undo keep their places elsewhere. */
function replaceDifference(state: EditorState, target: Node): Transaction {
  const { doc } = state
  const start = doc.content.findDiffStart(target.content)
  const ends = doc.content.findDiffEnd(target.content)
  if (start !== null && ends) {
    let { a, b } = ends
    const overlap = start - Math.min(a, b)
    if (overlap > 0) {
      a += overlap
      b += overlap
    }
    try {
      const tr = state.tr.replace(start, a, target.slice(start, b))
      if (tr.doc.eq(target)) return tr
    } catch {
      // The parts do not fit together, so everything is replaced.
    }
  }
  return state.tr.replaceWith(0, doc.content.size, target.content)
}
