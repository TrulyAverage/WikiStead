import { history } from 'prosemirror-history'
import 'prosemirror-gapcursor'
import { AllSelection, type Command, EditorState, NodeSelection, Selection, TextSelection } from 'prosemirror-state'
import { expect, test } from 'vitest'
import { clearCells, fromEditor, insertElement, insertNodes, keepShape, KEYS, setBlock, toEditor } from '../src/index.ts'
import { paste, readText } from '../src/paste.ts'
import { markupOf, page, schema } from './helpers.ts'

const start = (markup: string) => EditorState.create({ doc: toEditor(page(markup), schema), plugins: [history(), keepShape()] })
function find(state: EditorState, text: string, end = false): number {
  let found = -1
  state.doc.descendants((node, position) => {
    if (found < 0 && node.isText && node.text!.includes(text)) found = position + node.text!.indexOf(text) + (end ? text.length : 0)
  })
  return found
}
const select = (state: EditorState, from: string, to = from) => state.apply(state.tr.setSelection(TextSelection.create(state.doc, find(state, from), find(state, to, true))))
const cursor = (state: EditorState, text: string, end = false) => state.apply(state.tr.setSelection(TextSelection.create(state.doc, find(state, text, end))))
function run(state: EditorState, command: Command): EditorState {
  expect(command(state, (tr) => { state = state.apply(tr) })).toBe(true)
  state.doc.check()
  return state
}
const result = (state: EditorState) => markupOf(fromEditor(state.doc).document)
const canonical = (markup: string) => markupOf(page(markup))
const TABLE = 'Before.\n\n| h1 | h2 | h3 |\n| - | - | - |\n| aa | bb | cc |\n\nAfter.'
const refused = () => { throw new Error() }

test('cells stay under their headers, however text is taken out of them', () => {
  const over = canonical('Before.\n\n| h1 | h2 | h3 |\n| - | - | - |\n| new |  | cc |\n\nAfter.')
  expect(result(run(select(start(TABLE), 'aa', 'bb'), paste(readText('new', schema), refused)))).toBe(over)
  expect(result(run(select(start(TABLE), 'fore', 'h2'), KEYS.Backspace!))).toBe(canonical('Be\n\n|  |  | h3 |\n| - | - | - |\n| aa | bb | cc |\n\nAfter.'))
  expect(result(run(select(start(TABLE), 'bb', 'Aft'), KEYS.Delete!))).toBe(canonical('Before.\n\n| h1 | h2 | h3 |\n| - | - | - |\n| aa |  |  |\n\ner.'))
  expect(result(run(select(start(TABLE), 'h1', 'Aft'), KEYS.Delete!))).toBe('Before.\n\ner.')
  const two = start('| a | b |\n| - | - |\n\nMiddle.\n\n| c | d |\n| - | - |')
  expect(result(run(select(two, 'b', 'c'), KEYS.Delete!))).toBe(canonical('| a |  |\n| - | - |\n\n|  | d |\n| - | - |'))
  const state = start(TABLE)
  const cell = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, find(state, 'aa') - 1)))
  expect(result(run(cell, KEYS.Delete!))).toBe(canonical('Before.\n\n| h1 | h2 | h3 |\n| - | - | - |\n|  | bb | cc |\n\nAfter.'))
  expect(result(run(cell, paste(readText('new', schema), refused)))).toBe(canonical('Before.\n\n| h1 | h2 | h3 |\n| - | - | - |\n| new | bb | cc |\n\nAfter.'))
  expect(clearCells(select(start(TABLE), 'Before', 'Before'))).toBe(false)
})

test('code is pasted as it is', () => {
  const code = 'def f():\n    a = 1\n\n    return a'
  expect(result(run(cursor(start('```\nx\n```'), 'x', true), paste(readText(code, schema, true), refused)))).toBe(`\`\`\`\nx${code}\n\`\`\``)
})

test('another kind of text keeps words apart', () => {
  const lines = 'One\\\nTwo'
  expect(canonical(lines)).toBe(lines)
  expect(result(run(cursor(start(lines), 'One'), setBlock('heading')))).toBe('## One Two')
  expect(result(run(cursor(start(lines), 'One'), setBlock('code')))).toBe('```\nOne\nTwo\n```')
  expect(result(run(cursor(start('```\nOne\nTwo\n```'), 'One'), setBlock('paragraph')))).toBe(lines)
  expect(result(run(cursor(start('```\nOne\nTwo\n```'), 'One'), setBlock('heading')))).toBe('## One Two')
  expect(result(run(cursor(start(`## Head\n\n${lines}`), 'One'), KEYS.Backspace!))).toBe('## HeadOne Two')
  expect(result(run(cursor(start(`## Head\n\n${lines}`), 'Head', true), KEYS.Delete!))).toBe('## HeadOne Two')
  expect(result(run(cursor(start('Head\n\n```\nOne\nTwo\n```'), 'One'), KEYS.Backspace!))).toBe('HeadOne\\\nTwo')
  // Code cannot hold a footnote.
  expect(setBlock('code')(cursor(start('Word:footnote[Note.]'), 'Word'))).toBe(false)
  const joined = cursor(start('```\ncode\n```\n\nWord:footnote[Note.]'), 'Word')
  expect(result(run(joined, (state, dispatch) => { KEYS.Backspace!(state, dispatch); return true }))).toContain(':footnote[Note.]')
})

test('adding works wherever the cursor can be', () => {
  const all = start('One.')
  expect(result(run(all.apply(all.tr.setSelection(new AllSelection(all.doc))), insertElement('divider')))).toBe('One.\n\n---')
  const lines = start('---\n\n---')
  const between = lines.apply(lines.tr.setSelection(Selection.fromJSON(lines.doc, { type: 'gapcursor', pos: 1 })))
  expect(result(run(between, insertElement('quote')))).toMatch(/^---\n\n>?.*\n*---|^---/)
  expect(result(run(between, insertNodes([{ type: 'image', settings: { file: 'a.png' } }], { keepSelection: true })))).toBe('---\n\n::image{file="a.png"}\n\n---')
})
