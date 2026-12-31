import type { Node, ResolvedPos } from 'prosemirror-model'
import { type Command, type EditorState, NodeSelection, Selection, TextSelection, type Transaction } from 'prosemirror-state'
import { removeElementAt } from './commands.ts'
import { settingsIn } from './schema.ts'

export type Align = 'none' | 'left' | 'center' | 'right'

export interface PlaceInTable {
  table: Node
  position: number
  row: number
  rows: number
  column: number
  columns: number
  align: Align
}

/** The cell with the start of the selection. */
export function placeInTable({ selection }: EditorState): PlaceInTable | null {
  const { $from } = selection
  for (let depth = $from.depth; depth > 0; depth--) {
    const table = $from.node(depth)
    if (table.type.name !== 'table') continue
    const row = Math.min($from.index(depth), table.childCount - 1)
    const columns = table.child(row).childCount
    const column = $from.depth > depth ? Math.min($from.index(depth + 1), columns - 1) : 0
    return { table, position: $from.before(depth), row, rows: table.childCount, column, columns, align: alignOf(table.child(row).child(column)) }
  }
  return null
}
const alignOf = (cell: Node) => (settingsIn(cell).align ?? 'none') as Align

/** The position inside a cell, at its end. */
function endOf(table: Node, position: number, row: number, column: number): number {
  let at = position + 1
  for (let index = 0; index < row; index++) at += table.child(index).nodeSize
  at++
  for (let index = 0; index <= column; index++) at += table.child(row).child(index).nodeSize
  return at - 1
}

/** Changes the cells of the table, given and returned as rows. The cursor goes to the end of a cell. */
const rebuild = (change: (rows: Node[][], place: PlaceInTable) => { rows: Node[][]; row: number; column: number } | null): Command => (state, dispatch) => {
  const place = placeInTable(state)
  if (!place) return false
  const { table, position } = place
  const result = change(table.children.map((row) => [...row.children]), place)
  if (!result) return false
  if (!dispatch) return true
  if (result.rows.length === 0 || result.rows[0]!.length === 0) return removeElementAt(position)(state, dispatch)
  // Rows that stay the same are kept, so that the screen does not have to draw them again.
  const rows = result.rows.map((cells) => table.children.find((row) => row.childCount === cells.length && cells.every((cell, index) => row.child(index) === cell)) ?? state.schema.nodes.tableRow!.create(null, cells))
  const next = table.type.create(table.attrs, rows)
  const tr = state.tr.replaceWith(position + 1, position + table.nodeSize - 1, rows)
  dispatch(cursor(tr, endOf(next, position, result.row, result.column)))
  return true
}
const cursor = (tr: Transaction, position: number) => tr.setSelection(TextSelection.create(tr.doc, position)).scrollIntoView()

const emptyLike = (cell: Node) => cell.type.create(alignOf(cell) === 'none' ? { settings: {} } : { settings: { align: alignOf(cell) } })
const swap = <T>(list: T[], first: number, second: number): T[] => list.map((item, index) => (index === first ? list[second]! : index === second ? list[first]! : item))

export const addRow = (side: 'before' | 'after'): Command => rebuild((rows, { row, column }) => {
  const at = side === 'after' ? row + 1 : row
  return { rows: rows.toSpliced(at, 0, rows[row]!.map(emptyLike)), row: at, column }
})

export const addColumn = (side: 'before' | 'after'): Command => rebuild((rows, { row, column }) => {
  const at = side === 'after' ? column + 1 : column
  return { rows: rows.map((cells) => cells.toSpliced(at, 0, cells[0]!.type.create({ settings: {} }))), row, column: at }
})

export const removeRow: Command = rebuild((rows, { row, column }) => ({ rows: rows.toSpliced(row, 1), row: Math.min(row, rows.length - 2), column }))

export const removeColumn: Command = rebuild((rows, { row, column, columns }) => ({ rows: rows.map((cells) => cells.toSpliced(column, 1)), row, column: Math.min(column, columns - 2) }))

export const moveRow = (direction: 'up' | 'down'): Command => rebuild((rows, { row, column }) => {
  const other = direction === 'up' ? row - 1 : row + 1
  return rows[other] ? { rows: swap(rows, row, other), row: other, column } : null
})

/** Up means to the left. */
export const moveColumn = (direction: 'up' | 'down'): Command => rebuild((rows, { row, column, columns }) => {
  const other = direction === 'up' ? column - 1 : column + 1
  return other >= 0 && other < columns ? { rows: rows.map((cells) => swap(cells, column, other)), row, column: other } : null
})

/** Alignment belongs to a whole column. */
export const alignColumn = (align: Align): Command => (state, dispatch) => {
  const place = placeInTable(state)
  if (!place) return false
  const { table, position, column } = place
  const { tr } = state
  let at = position + 2
  for (const row of table.children) {
    let cell = at
    for (let index = 0; index < column; index++) cell += row.child(index).nodeSize
    if (alignOf(row.child(column)) !== align) tr.setNodeAttribute(cell, 'settings', align === 'none' ? {} : { align })
    at += row.nodeSize
  }
  dispatch?.(tr)
  return true
}

/** Goes to the cell below, and starts another row at the end. */
export const nextRow: Command = (state, dispatch) => {
  const place = placeInTable(state)
  if (!place || state.selection.$from.parent.type.name !== 'tableCell') return false
  const { table, position, row, rows, column } = place
  if (row === rows - 1) return addRow('after')(state, dispatch)
  dispatch?.(cursor(state.tr, endOf(table, position, row + 1, column)))
  return true
}

/** Goes to the start of the next cell or the end of the one before. False at the ends of the table. */
export const stepCell = (direction: 'next' | 'back'): Command => (state, dispatch) => {
  const place = placeInTable(state)
  if (!place) return false
  const { table, position, row, rows, column, columns } = place
  const at = row * columns + column + (direction === 'next' ? 1 : -1)
  if (at < 0 || at >= rows * columns) return false
  const [y, x] = [Math.floor(at / columns), at % columns]
  const end = endOf(table, position, y, x)
  dispatch?.(cursor(state.tr, direction === 'back' ? end : end - table.child(y).child(x).content.size))
  return true
}

/** Goes to the cell above or below, or out of the table from its first or last row. */
export const stepRow = (direction: 'up' | 'down'): Command => (state, dispatch) => {
  const place = placeInTable(state)
  if (!place) return false
  const { table, position, row, rows, column } = place
  const next = direction === 'up' ? row - 1 : row + 1
  if (next >= 0 && next < rows) dispatch?.(cursor(state.tr, endOf(table, position, next, column)))
  else {
    const outside = Selection.findFrom(state.doc.resolve(direction === 'up' ? position : position + table.nodeSize), direction === 'up' ? -1 : 1)
    if (!outside) return false
    dispatch?.(state.tr.setSelection(outside).scrollIntoView())
  }
  return true
}

/** Where the table with this position starts and ends, if it is in a cell. */
function tableAround($position: ResolvedPos): { start: number; end: number } | null {
  if ($position.parent.type.name !== 'tableCell') return null
  const depth = $position.depth - 2
  return { start: $position.before(depth), end: $position.after(depth) }
}

/** Deletes the text between two places in cells of one table, and keeps the cells. */
function emptyCells(tr: Transaction, from: number, to: number): void {
  const start = tr.steps.length
  tr.doc.nodesBetween(from, to, (node, position) => {
    if (node.type.name !== 'tableCell') return true
    const [first, last] = [Math.max(from, position + 1), Math.min(to, position + node.nodeSize - 1)]
    const mapping = tr.mapping.slice(start)
    if (first < last) tr.delete(mapping.map(first), mapping.map(last))
    return false
  })
}

/**
 * Deletes the selection if it touches cells of a table without holding all of it. The other cells stay under their
 * headers, which they would not if whole cells were taken out. Null for any other selection.
 */
export function withoutCells(state: EditorState): Transaction | null {
  const { selection, tr } = state
  const { $from, $to } = selection
  if (selection instanceof NodeSelection) {
    if (selection.node.type.name !== 'tableCell') return null
    if (selection.node.content.size > 0) tr.delete(selection.from + 1, selection.to - 1)
    return tr.setSelection(TextSelection.create(tr.doc, selection.from + 1))
  }
  if (!(selection instanceof TextSelection) || $from.sameParent($to)) return null
  let first = tableAround($from)
  let last = tableAround($to)
  if (!first && !last) return null
  if (first && last && first.start === last.start) emptyCells(tr, $from.pos, $to.pos)
  else {
    // A table that is selected from its first to its last cell goes as a whole.
    let [from, to] = [$from.pos, $to.pos]
    if (first && from === first.start + 3) [from, first] = [first.start, null]
    if (last && to === last.end - 3) [to, last] = [last.end, null]
    if (last) emptyCells(tr, last.start, to)
    tr.delete(first ? first.end : from, last ? last.start : to)
    if (first) emptyCells(tr, from, first.end)
    return tr.setSelection(Selection.near(tr.doc.resolve(Math.min(from, tr.doc.content.size))))
  }
  return tr.setSelection(TextSelection.create(tr.doc, $from.pos))
}

export const clearCells: Command = (state, dispatch) => {
  const tr = withoutCells(state)
  if (tr) dispatch?.(tr.scrollIntoView())
  return tr !== null
}
