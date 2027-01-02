import { baseKeymap, chainCommands, createParagraphNear, deleteSelection, joinBackward, joinForward, lift, newlineInCode, selectNodeBackward, selectNodeForward, splitBlock } from 'prosemirror-commands'
import { redo, undo } from 'prosemirror-history'
import type { ResolvedPos } from 'prosemirror-model'
import { splitListItem } from 'prosemirror-schema-list'
import { type Command, NodeSelection, Selection, TextSelection } from 'prosemirror-state'
import { convertBlocks, fitWords, indent, insertElement, outdent, selectAround, setBlock, toggleMark } from './commands.ts'
import { isOwn, registryOf, typeOf } from './schema.ts'
import { clearCells, nextRow, stepCell, stepRow } from './tables.ts'

/** Leaves a box or list from an empty last paragraph. In the middle, a new line must not cut the element in two. */
const leaveContainer: Command = (state, dispatch, view) => {
  const { $from, empty } = state.selection
  if (!empty || $from.parent.type.name !== 'paragraph' || $from.parent.content.size > 0 || $from.depth < 2) return false
  if ($from.node(-1).type.name === 'listItem' && $from.index(-1) === 0) return outdent(state, dispatch, view)
  const container = $from.node(-1)
  if (container.childCount < 2 || $from.index(-1) !== container.childCount - 1) return false
  return lift(state, dispatch, view)
}

/** Goes into a selected element, or starts a paragraph below one without text. */
const enterSelected: Command = (state, dispatch) => {
  const { selection } = state
  if (!(selection instanceof NodeSelection) || selection.node.isInline) return false
  const place = textIn(selection)
  if (place) dispatch?.(state.tr.setSelection(place).scrollIntoView())
  else return addBelow(state, dispatch)
  return true
}

/** The cursor at the start of the text in a selected element. */
export function textIn(selection: NodeSelection): Selection | null {
  const { $from, node, to } = selection
  if (node.isLeaf || node.isInline) return null
  const found = Selection.findFrom($from.doc.resolve(selection.from + 1), 1, true)
  return found && found.to < to ? found : null
}

/** Starts a paragraph after the current box, list, table or other element, wherever in it the cursor is. */
export const addBelow: Command = (state, dispatch) => addBeside(state, dispatch, 'after')
export const addAbove: Command = (state, dispatch) => addBeside(state, dispatch, 'before')

const addBeside = (state: Parameters<Command>[0], dispatch: Parameters<Command>[1], side: 'before' | 'after'): boolean => {
  const { selection } = state
  const { $from } = selection
  const registry = registryOf(state.schema)
  let position: number | null = null
  if (selection instanceof NodeSelection && registry.get(typeOf(selection.node))?.placement === 'block') position = side === 'after' ? selection.to : selection.from
  for (let depth = $from.depth; position === null && depth > 0; depth--) {
    const node = $from.node(depth)
    const around = depth === 1 || node.type.name === 'code' || !node.inlineContent
    if (around && registry.get(typeOf(node))?.placement === 'block') position = $from[side](depth)
  }
  if (position === null) return false
  const tr = state.tr.insert(position, state.schema.nodes.paragraph!.create())
  dispatch?.(tr.setSelection(TextSelection.create(tr.doc, position + 1)).scrollIntoView())
  return true
}

/** Tabs hide what is not open, so the arrow keys have to open the next one themselves. */
const throughTabs = (key: 'up' | 'down' | 'left' | 'right'): Command => (state, dispatch, view) => {
  const { selection } = state
  const forward = key === 'down' || key === 'right'
  if (!(selection instanceof TextSelection) || !selection.empty || !view?.endOfTextblock(key)) return false
  const { $from } = selection
  const depth = depthOf($from, 'tab')
  if (depth < 0) return false
  // Only from the very last or first line of the tab.
  for (let level = depth; level < $from.depth; level++) if ($from.index(level) !== (forward ? $from.node(level).childCount - 1 : 0)) return false
  const next = $from.index(depth - 1) + (forward ? 1 : -1)
  if (next < 0 || next >= $from.node(depth - 1).childCount) return false
  const place = Selection.findFrom(state.doc.resolve(forward ? $from.after(depth) + 1 : $from.before(depth) - 1), forward ? 1 : -1)
  if (!place) return false
  dispatch?.(state.tr.setSelection(place).scrollIntoView())
  return true
}

function depthOf($position: ResolvedPos, type: string): number {
  for (let depth = $position.depth; depth > 0; depth--) if ($position.node(depth).type.name === type) return depth
  return -1
}

/** Between cells and out of the table, from the edge of the text in a cell. */
const throughCells = (key: 'up' | 'down' | 'left' | 'right'): Command => (state, dispatch, view) => {
  const { selection } = state
  if (!(selection instanceof TextSelection) || !selection.empty || selection.$from.parent.type.name !== 'tableCell' || !view?.endOfTextblock(key)) return false
  return (key === 'up' || key === 'down' ? stepRow(key) : stepCell(key === 'right' ? 'next' : 'back'))(state, dispatch)
}

/** Joins two pieces of text as another command does, but keeps the words of the second one apart and its footnotes. */
const joining = (side: -1 | 1, join: Command): Command => (state, dispatch, view) => {
  const { $from, empty } = state.selection
  const edge = side < 0 ? 0 : $from.parent.content.size
  const other = empty && $from.parent.isTextblock && $from.parentOffset === edge && Selection.findFrom(state.doc.resolve(side < 0 ? $from.before() : $from.after()), side, true)
  if (!other || !other.$from.parent.isTextblock) return join(state, dispatch, view)
  const [into, moved] = side < 0 ? [other.$from, $from] : [$from, other.$from]
  const { tr } = state
  // Nothing happens instead of losing something.
  const fits = moved.parent.type.spec.code && into.parent.type.name === 'paragraph'
    ? convertBlocks(tr, moved.pos, moved.pos, into.parent.type, {}) !== null
    : fitWords(tr, moved.before(), into.parent.type)
  if (!fits) return true
  if (!tr.docChanged) return join(state, dispatch, view)
  return join(state.apply(tr), dispatch && ((joined) => {
    for (const step of joined.steps) tr.step(step)
    dispatch(tr.setSelection(Selection.fromJSON(tr.doc, joined.selection.toJSON())).scrollIntoView())
  }), view)
}

/** Deleting backwards out of an own element would take its fields away, so it is selected first. */
const selectOwn: Command = (state, dispatch) => {
  const { $from, empty } = state.selection
  if (!empty || !$from.parent.isTextblock || $from.parentOffset > 0 || $from.depth < 2 || $from.index(-1) > 0 || !isOwn($from.node(-1))) return false
  dispatch?.(state.tr.setSelection(NodeSelection.create(state.doc, $from.before(-1))))
  return true
}

const redoing: Command = (state, dispatch) => redo(state, dispatch)

/** Tab is left alone, so that people who use the keyboard can get out again. */
export const KEYS: Record<string, Command> = {
  ...baseKeymap,
  Enter: chainCommands(enterSelected, newlineInCode, nextRow, (state, dispatch, view) => splitListItem(state.schema.nodes.listItem!)(state, dispatch, view), createParagraphNear, leaveContainer, splitBlock),
  'Mod-Enter': addBelow,
  'Mod-Shift-Enter': addAbove,
  'Shift-Enter': chainCommands(newlineInCode, insertElement('break')),
  Backspace: chainCommands(clearCells, deleteSelection, selectOwn, joining(-1, joinBackward), selectNodeBackward),
  Delete: chainCommands(clearCells, deleteSelection, joining(1, joinForward), selectNodeForward),
  Escape: selectAround,
  ArrowUp: chainCommands(throughCells('up'), throughTabs('up')),
  ArrowDown: chainCommands(throughCells('down'), throughTabs('down')),
  ArrowLeft: chainCommands(throughCells('left'), throughTabs('left')),
  ArrowRight: chainCommands(throughCells('right'), throughTabs('right')),
  'Mod-z': undo,
  'Mod-Shift-z': redoing,
  'Mod-y': redoing,
  'Mod-b': toggleMark('bold'),
  'Mod-i': toggleMark('italic'),
  'Mod-e': toggleMark('code'),
  'Mod-Alt-0': setBlock('paragraph'),
  'Mod-Alt-2': setBlock('heading', { level: 2 }),
  'Mod-Alt-3': setBlock('heading', { level: 3 }),
  'Mod-Alt-4': setBlock('heading', { level: 4 }),
  'Mod-]': indent,
  'Mod-[': outdent,
}
