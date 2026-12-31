import { arbitraryDocument } from '@wikistead/document/testing'
import { coreRegistry, validateDocument } from '@wikistead/document'
import * as fc from 'fast-check'
import type { Node } from 'prosemirror-model'
import { EditorState, NodeSelection } from 'prosemirror-state'
import { expect, test } from 'vitest'
import { describeMove, fromEditor, keepShape, moveElement, moveElementTo, toEditor } from '../src/index.ts'
import { markupOf, page, schema } from './helpers.ts'

const start = (markup: string) => EditorState.create({ doc: toEditor(page(markup), schema), plugins: [keepShape()] })
const find = (doc: Node, type: string, number = 0): number => {
  const found: number[] = []
  doc.descendants((node, position) => { if (node.type.name === type) found.push(position) })
  return found[number]!
}
function move(state: EditorState, from: number, to: number): EditorState | null {
  let after: EditorState | null = null
  moveElementTo(from, to)(state, (tr) => { after = state.apply(tr) })
  return after
}
const result = (state: EditorState | null) => state && markupOf(fromEditor(state.doc).document)

test('an element moves to another place and stays selected', () => {
  const state = start(':::box\na\n:::\n\n::::columns\n:::column\nb\n:::\n\n:::column\nc\n:::\n::::')
  const there = move(state, find(state.doc, 'box'), find(state.doc, 'column', 1) + 1)!
  expect(result(there)).toBe(':::::columns\n:::column\nb\n:::\n\n::::column\n:::box\na\n:::\n\nc\n::::\n:::::')
  expect((there.selection as NodeSelection).node.type.name).toBe('box')
  expect(result(move(there, find(there.doc, 'box'), 0))).toBe(result(state))
})

test('what it leaves behind stays whole', () => {
  const box = start('a\n\n:::box\nb\n:::')
  expect(result(move(box, find(box.doc, 'paragraph', 1), 0))).toBe('b\n\na\n\n:::box\n:::')
  const list = start('- a\n\nb\n\n1. c')
  expect(result(move(list, find(list.doc, 'listItem'), find(list.doc, 'list', 1) + 1))).toBe('b\n\n1. a\n2. c')
})

test('parts only go among their own kind, and nothing goes into itself', () => {
  const state = start('::::columns\n:::column\na\n:::\n\n:::column\nb\n:::\n::::\n\n:::box\nc\n:::')
  const [column, box] = [find(state.doc, 'column'), find(state.doc, 'box')]
  expect(move(state, column, 0)).toBeNull()
  expect(move(state, column, box + 1)).toBeNull()
  expect(move(state, box, find(state.doc, 'columns') + 1)).toBeNull()
  expect(move(state, box, box + 1)).toBeNull()
  expect(move(state, box, box)).toBeNull()
  expect(move(state, box, box + state.doc.nodeAt(box)!.nodeSize)).toBeNull()
  expect(result(move(state, column, state.doc.nodeAt(0)!.nodeSize - 1))).toContain('b\n:::\n\n:::column\na')
})

test('people hear where an element went', () => {
  const state = start('a\n\n:::box\nb\n:::\n\nc')
  const say = (state: EditorState, position: number, direction: 'up' | 'down') => {
    let text = ''
    moveElement(direction, position)(state, (tr) => { text = describeMove(state, state.apply(tr), position) })
    return text
  }
  expect(say(state, find(state.doc, 'box'), 'up')).toBe('Box moved up, now 1 of 3')
  expect(say(state, find(state.doc, 'box'), 'down')).toBe('Box moved down, now 3 of 3')
  expect(say(state, find(state.doc, 'paragraph', 1), 'up')).toBe('Paragraph moved out of Box')
  const into = move(state, 0, find(state.doc, 'box') + 1)!
  expect(describeMove(state, into, 0)).toBe('Paragraph moved into Box, now 1 of 2')
})

test('any move keeps the page valid and loses nothing', async () => {
  await fc.assert(fc.property(arbitraryDocument(coreRegistry), fc.nat(), fc.nat(), (document, a, b) => {
    const state = EditorState.create({ doc: toEditor(document, schema), plugins: [keepShape()] })
    const places: number[] = []
    state.doc.descendants((node, position) => {
      if (!node.isInline) places.push(position)
      return !node.inlineContent
    })
    if (places.length === 0) return
    const from = places[a % places.length]!
    const after = move(state, from, places[b % places.length]!)
    if (!after) return
    after.doc.check()
    expect(validateDocument(fromEditor(after.doc).document, coreRegistry)).toMatchObject({ ok: true })
    expect([...after.doc.textContent].sort().join('')).toBe([...state.doc.textContent].sort().join(''))
  }), { numRuns: Number(process.env.RUNS ?? 300) })
})
