import { coreRegistry, validateDocument } from '@wikistead/document'
import { type Command, EditorState, TextSelection } from 'prosemirror-state'
import { expect, test } from 'vitest'
import {
  addColumn, addRow, alignColumn, clearCells, fromEditor, insertElement, keepShape, moveColumn, moveRow, nextRow, placeInTable, removeColumn, removeRow, stepCell, toEditor,
} from '../src/index.ts'
import { markupOf, page, schema } from './helpers.ts'

const TABLE = '| a | b |\n| - | - |\n| c | d |\n| e | f |'
const canonical = (markup: string) => markupOf(page(markup))
/** The table with the cursor behind a text. A second text ends a selection. */
function at(markup: string, text: string, to = text): EditorState {
  const state = EditorState.create({ doc: toEditor(page(markup), schema), plugins: [keepShape()] })
  const places: number[] = [0, 0]
  state.doc.descendants((node, position) => {
    if (node.text === text) places[0] = position + (to === text ? node.nodeSize : 0)
    if (node.text === to) places[1] = position + node.nodeSize
  })
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, places[0]!, places[1])))
}
function run(state: EditorState, ...commands: Command[]): EditorState {
  for (const command of commands) {
    expect(command(state)).toBe(true)
    command(state, (tr) => { state = state.apply(tr) })
    state.doc.check()
    expect(validateDocument(fromEditor(state.doc).document, coreRegistry)).toMatchObject({ ok: true })
  }
  return state
}
const type = (text: string): Command => (state, dispatch) => { dispatch?.(state.tr.insertText(text)); return true }
const result = (state: EditorState) => markupOf(fromEditor(state.doc).document)
const after = (text: string, ...commands: Command[]) => result(run(at(TABLE, text), ...commands))

test('a new table has the cursor in its first cell', () => {
  const empty = EditorState.create({ doc: toEditor(page(''), schema) })
  expect(result(run(empty, insertElement('table'), type('x')))).toBe(canonical('| x |  |\n| - | - |\n|  |  |\n|  |  |'))
})

test('rows', () => {
  expect(after('c', addRow('after'), type('x'))).toBe(canonical('| a | b |\n| - | - |\n| c | d |\n| x |  |\n| e | f |'))
  expect(after('b', addRow('before'), type('x'))).toBe(canonical('|  | x |\n| - | - |\n| a | b |\n| c | d |\n| e | f |'))
  expect(after('d', removeRow, type('x'))).toBe(canonical('| a | b |\n| - | - |\n| e | fx |'))
  expect(after('f', removeRow, type('x'))).toBe(canonical('| a | b |\n| - | - |\n| c | dx |'))
  expect(after('b', moveRow('down'), type('x'))).toBe(canonical('| c | d |\n| - | - |\n| a | bx |\n| e | f |'))
  expect(after('e', moveRow('up'))).toBe(canonical('| a | b |\n| - | - |\n| e | f |\n| c | d |'))
  expect(moveRow('up')(at(TABLE, 'a'))).toBe(false)
  expect(moveRow('down')(at(TABLE, 'e'))).toBe(false)
})

test('columns', () => {
  expect(after('c', addColumn('after'), type('x'))).toBe(canonical('| a |  | b |\n| - | - | - |\n| c | x | d |\n| e |  | f |'))
  expect(after('c', addColumn('before'), type('x'))).toBe(canonical('|  | a | b |\n| - | - | - |\n| x | c | d |\n|  | e | f |'))
  expect(after('d', removeColumn, type('x'))).toBe(canonical('| a |\n| - |\n| cx |\n| e |'))
  expect(after('d', moveColumn('up'), type('x'))).toBe(canonical('| b | a |\n| - | - |\n| dx | c |\n| f | e |'))
  expect(moveColumn('down')(at(TABLE, 'd'))).toBe(false)
  expect(after('d', alignColumn('right'))).toBe(canonical('| a | b |\n| - | -: |\n| c | d |\n| e | f |'))
  expect(after('d', alignColumn('right'), addColumn('after'), alignColumn('none'), addRow('after'), type('x'))).toBe(canonical('| a | b |  |\n| - | -: | - |\n| c | d |  |\n|  |  | x |\n| e | f |  |'))
  expect(after('d', alignColumn('right'), alignColumn('none'))).toBe(TABLE)
})

test('a table without rows or columns is gone', () => {
  expect(result(run(at('x\n\n| a | b |\n| - | - |\n\ny', 'a'), removeRow))).toBe('x\n\ny')
  expect(result(run(at('| a |\n| - |\n| b |', 'b'), removeColumn))).toBe('')
})

test('what is deleted across cells leaves every row whole', () => {
  expect(result(run(at(TABLE, 'b', 'd'), clearCells))).toBe(canonical('| a |  |\n| - | - |\n|  |  |\n| e | f |'))
  expect(result(run(at('| a | b | c |\n| - | - | - |\n| d | e | f |', 'a', 'c'), clearCells))).toBe(canonical('|  |  |  |\n| - | - | - |\n| d | e | f |'))
  expect(clearCells(at(TABLE, 'b'))).toBe(false)
  // Any other way to delete is repaired.
  const state = at(TABLE, 'b', 'd')
  expect(result(run(state, (state, dispatch) => { dispatch?.(state.tr.deleteSelection()); return true }))).toBe(canonical('| a |  |\n| - | - |\n| e | f |'))
})

test('going from cell to cell', () => {
  expect(after('c', nextRow, type('x'))).toBe(canonical('| a | b |\n| - | - |\n| c | d |\n| ex | f |'))
  expect(after('f', nextRow, type('x'))).toBe(canonical('| a | b |\n| - | - |\n| c | d |\n| e | f |\n|  | x |'))
  expect(after('b', stepCell('next'), type('x'))).toBe(canonical('| a | b |\n| - | - |\n| xc | d |\n| e | f |'))
  expect(after('c', stepCell('back'), type('x'))).toBe(canonical('| a | bx |\n| - | - |\n| c | d |\n| e | f |'))
  expect(stepCell('next')(at(TABLE, 'f'))).toBe(false)
  expect(nextRow(at('x', 'x'))).toBe(false)
  expect(placeInTable(at(TABLE, 'd'))).toMatchObject({ row: 1, rows: 3, column: 1, columns: 2, align: 'none' })
  expect(placeInTable(at('x', 'x'))).toBeNull()
})
