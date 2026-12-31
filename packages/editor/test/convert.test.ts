import { coreRegistry, type ElementNode, normalizeDocument, type PageDocument } from '@wikistead/document'
import { arbitraryDocument } from '@wikistead/document/testing'
import { elementLook } from '@wikistead/render'
import * as fc from 'fast-check'
import { type Node } from 'prosemirror-model'
import { EditorState } from 'prosemirror-state'
import { expect, test } from 'vitest'
import { fromEditor, toEditor } from '../src/index.ts'
import { page, schema } from './helpers.ts'

const documents = arbitraryDocument(coreRegistry)

function* elements(nodes: ElementNode[], parent: number[] = []): Generator<{ node: ElementNode; path: number[] }> {
  for (const [index, node] of nodes.entries()) {
    if (node.type === 'text' || coreRegistry.get(node.type)?.placement === 'inline') continue
    yield { node, path: [...parent, index] }
    if (node.children) yield* elements(node.children as ElementNode[], [...parent, index])
  }
}

test('every page comes back unchanged', async () => {
  await fc.assert(fc.property(documents, (document) => {
    const doc = toEditor(document, schema)
    doc.check()
    expect(fromEditor(doc).document).toEqual(normalizeDocument(document, coreRegistry))
  }), { numRuns: 2000 })
})

test('typing a letter changes only its paragraph', async () => {
  await fc.assert(fc.property(documents, fc.nat(), (document, choice) => {
    const doc = toEditor(document, schema)
    const places: number[] = []
    // The letter goes behind the first one, so that it takes over the formatting.
    doc.descendants((node, position) => { if (node.type.name === 'paragraph' && node.children.some((child) => child.isText)) places.push(position) })
    if (places.length === 0) return
    const position = places[choice % places.length]!
    const before = fromEditor(doc)
    const state = EditorState.create({ doc })
    let offset = position + 1
    while (!doc.nodeAt(offset)?.isText) offset += doc.nodeAt(offset)!.nodeSize
    const after = fromEditor(state.apply(state.tr.insertText('x', offset + 1)).doc)
    const path = before.pathAt(position)
    expect(path).not.toEqual([])
    const without = ({ children }: PageDocument) => {
      const copy = structuredClone(children)
      let list = copy
      for (const index of path.slice(0, -1)) list = list[index]!.children as ElementNode[]
      expect(list[path.at(-1)!]!.type).toBe('paragraph')
      list[path.at(-1)!] = { type: 'removed' }
      return copy
    }
    expect(without(after.document)).toEqual(without(before.document))
    expect(after.document).not.toEqual(before.document)
  }), { numRuns: 500 })
})

test('elements are found by their path and by their position', async () => {
  await fc.assert(fc.property(documents, (document) => {
    const doc = toEditor(document, schema)
    const result = fromEditor(doc)
    for (const { node, path } of elements(result.document.children)) {
      const position = result.positionOf(path)!
      expect(doc.nodeAt(position)?.type.name).toBe(node.type)
      // Lists that belong together are one list afterwards, and the first one stands for all of them.
      expect(result.pathAt(position)).toEqual(path)
    }
  }), { numRuns: 500 })
})

test('empty paragraphs do not count', () => {
  const box = schema.nodes.box!.create(null, schema.nodes.paragraph!.create(null, schema.text('a')))
  const doc = schema.nodes.doc!.create(null, [box, schema.nodes.paragraph!.create(), box])
  const { positionOf, pathAt, document } = fromEditor(doc)
  expect(document.children).toHaveLength(2)
  expect(positionOf([1])).toBe(box.nodeSize + 2)
  expect(pathAt(box.nodeSize + 2)).toEqual([1])
  expect(pathAt(box.nodeSize + 1)).toEqual([0])
  expect(positionOf([5])).toBeNull()
  // Text inside a paragraph leads to the paragraph.
  expect(positionOf([1, 0, 0])).toBe(box.nodeSize + 3)
})

test('an empty page has a place to write', () => {
  const doc = toEditor({ version: 1, children: [] }, schema)
  expect(doc.childCount).toBe(1)
  expect(doc.firstChild!.type.name).toBe('paragraph')
  expect(fromEditor(doc).document).toEqual({ version: 1, children: [] })
  expect(toEditor(page(':::box\n:::'), schema).firstChild!.firstChild!.type.name).toBe('paragraph')
})

test('a line break in a footnote is dropped where the text around it allows none', () => {
  const note = schema.nodes.footnote!.create(null, [schema.text('a'), schema.nodes.break!.create(), schema.text('b')])
  const inside = (type: string) => fromEditor(schema.nodes.doc!.create(null, schema.nodes[type]!.create(null, [schema.text('x'), note]))).document.children[0]!.children![1]
  expect(inside('paragraph')).toMatchObject({ children: [{ text: 'a' }, { type: 'break' }, { text: 'b' }] })
  expect(inside('heading')).toEqual({ type: 'footnote', children: [{ type: 'text', text: 'a b' }] })
})

test('elements look in the editor as they do on the page', async () => {
  await fc.assert(fc.property(documents, (document) => {
    toEditor(document, schema).descendants((node: Node) => {
      const look = elementLook({ type: node.type.name, settings: node.attrs.settings }, coreRegistry)
      if (look.length === 0) return
      const [, attributes] = node.type.spec.toDOM!(node) as unknown as [string, { class: string; style: string }]
      expect(attributes.class.split(' ')).toEqual(look.filter((part) => typeof part === 'string'))
      for (const part of look) if (typeof part !== 'string') expect(attributes.style).toContain(`${part.property}:${part.value};`)
    })
  }), { numRuns: 200 })
})
