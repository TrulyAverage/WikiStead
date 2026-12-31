// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { coreRegistry, LIMITS, normalizeDocument, validateDocument } from '@wikistead/document'
import { arbitraryDocument } from '@wikistead/document/testing'
import * as fc from 'fast-check'
import type { Node } from 'prosemirror-model'
import { AllSelection, EditorState, NodeSelection, TextSelection } from 'prosemirror-state'
import { describe, expect, test } from 'vitest'
import { fromEditor, keepShape, toEditor } from '../src/index.ts'
import { paste, readClipboard, readText, writeClipboard } from '../src/paste.ts'
import { markupOf, page, schema } from './helpers.ts'

const start = (markup: string) => EditorState.create({ doc: toEditor(page(markup), schema), plugins: [keepShape()] })
const result = ({ doc }: { doc: Node }) => markupOf(fromEditor(doc).document)
const canonical = (markup: string) => markupOf(page(markup))
const sample = (name: string) => readFileSync(join(import.meta.dirname, 'clipboard', name), 'utf8')

function put(state: EditorState, slice: ReturnType<typeof readText>): EditorState {
  let refused = ''
  let after = state
  paste(slice, (why) => { refused = why })(state, (tr) => { after = state.apply(tr) })
  after.doc.check()
  expect(validateDocument(fromEditor(after.doc).document, coreRegistry)).toMatchObject({ ok: true })
  return refused ? Object.assign(Object.create(after) as EditorState, { refused }) : after
}
const read = (html: string) => result(put(start(''), readClipboard(html, schema, 'https://skerry.example').slice))
function at(state: EditorState, text: string): EditorState {
  let place = 0
  state.doc.descendants((node, position) => { if (node.isText && node.text!.includes(text)) place = position + node.text!.indexOf(text) + text.length })
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, place)))
}
function find(doc: Node, type: string): number {
  let found = -1
  doc.descendants((node, position) => { if (found < 0 && node.type.name === type) found = position })
  return found
}
const select = (state: EditorState, type: string) => state.apply(state.tr.setSelection(NodeSelection.create(state.doc, find(state.doc, type))))
const copy = (state: EditorState) => writeClipboard(state.selection.content(), 'https://skerry.example')

describe('from other programs', () => {
  test.each(['word', 'google-docs', 'libreoffice', 'fandom', 'wikidot'])('%s', (name) => {
    expect(read(sample(`${name}.html`))).toBe(canonical(sample(`${name}.md`)))
  })

  test('images from elsewhere are counted, images of this wiki are kept', () => {
    expect(readClipboard(sample('word.html'), schema).images).toBe(1)
    const own = '<figure><img src="https://files.example/0b7c1f8a-3c55-4a0e-9b2e-2f6c1d9e8a77/page/map.png?until=1&sign=x" alt="Map"><figcaption>The island</figcaption></figure>'
    const { slice, images } = readClipboard(own, schema)
    expect(images).toBe(0)
    expect(slice.content.firstChild!.attrs.settings).toEqual({ file: 'map.png', alt: 'Map', caption: 'The island' })
  })

  test('links of this wiki lose the address in front', () => {
    expect(read('<a href="https://skerry.example/pier#lamp">a</a> <a href="https://skerry.example.org/x">b</a> <a href="https://skerry.example">c</a>'))
      .toBe('[a](/pier#lamp) [b](https://skerry.example.org/x) [c](/)')
  })
})

describe('nothing is trusted', () => {
  const element = (settings: string) => `<div data-ws-slice="0 0"><div data-ws="box" data-ws-settings='${settings}'><p data-ws="paragraph">a</p></div></div>`
  test('settings that are not allowed', () => {
    expect(read(element('{"width":"9999px","color":"red"}'))).toBe(':::box{color="red"}\na\n:::')
    expect(read(element('{"onclick":"x","__proto__":{"color":"red"}}'))).toBe(':::box\na\n:::')
    expect(read(element('{"color":'))).toBe(':::box\na\n:::')
    expect(read(element('null'))).toBe(':::box\na\n:::')
    expect(read('<div data-ws="unknown"><p>a</p></div>')).toBe('a')
    expect(read('<div data-ws-slice="0 0"><figure data-ws="image"></figure><section data-ws="tab"><p data-ws="paragraph">b</p></section></div>')).toBe('b')
  })

  test('scripts, links that run something, and strange characters', () => {
    expect(read('<p>a<script>alert(1)</script><img src=x onerror="alert(1)"><a href="javascript:alert(1)">b</a><a href="java\nscript:alert(1)">c</a>\u0000\uFEFFd</p>')).toBe('abcd')
    expect(read('<p onclick="x" style="color:red;position:fixed">a</p><iframe src="https://example.org"></iframe><style>p{}</style>')).toBe('a')
  })

  test('wrong openings and endless nesting', () => {
    for (const open of ['9 9', '-1 5', 'x y', '1e9 0', '']) expect(read(`<div data-ws-slice="${open}"><p data-ws="paragraph">a</p></div>`)).toBe('a')
    expect(read(`${'<div>'.repeat(3000)}a`)).toBe('a')
    const quotes = put(start('x'), readClipboard(`${'<blockquote>'.repeat(30)}a`, schema).slice)
    expect(quotes).toMatchObject({ refused: 'deep' })
    expect(result(quotes)).toBe('x')
  })

  test('cells over several rows and columns', () => {
    expect(read('<table><tr><td rowspan=2 colspan=2>a</td><td>b</td></tr><tr><td>c</td></tr><tr><td>d</td></tr></table>')).toBe(canonical('| a |  | b |\n| - | - | - |\n|  |  | c |\n| d |  |  |'))
    expect(read('<table><tr><td colspan=1000000>a</td></tr></table>').split('\n')[0]!.split('|').length).toBeLessThan(110)
  })

  test('too much text', () => {
    const state = put(start('x'), readText('a'.repeat(LIMITS.textLength + 1), schema))
    expect(state).toMatchObject({ refused: 'large' })
    expect(result(state)).toBe('x')
  })
})

describe('copying', () => {
  test('a whole page comes out the same', async () => {
    await fc.assert(fc.property(arbitraryDocument(coreRegistry), (document) => {
      const state = EditorState.create({ doc: toEditor(document, schema) })
      const { html } = copy(state.apply(state.tr.setSelection(new AllSelection(state.doc))))
      const pasted = put(start(''), readClipboard(html, schema, 'https://skerry.example').slice)
      expect(fromEditor(pasted.doc).document).toEqual(normalizeDocument(document, coreRegistry))
    }), { numRuns: Number(process.env.RUNS ?? 300) })
  })

  test('any part of a page fits anywhere', async () => {
    await fc.assert(fc.property(arbitraryDocument(coreRegistry), arbitraryDocument(coreRegistry), fc.nat(), fc.nat(), fc.nat(), (from, to, a, b, c) => {
      const source = EditorState.create({ doc: toEditor(from, schema) })
      const [anchor, head] = [a % (source.doc.content.size + 1), b % (source.doc.content.size + 1)]
      const selection = TextSelection.between(source.doc.resolve(anchor), source.doc.resolve(head))
      const { slice } = readClipboard(writeClipboard(selection.content(), 'https://skerry.example').html, schema, 'https://skerry.example')
      const state = EditorState.create({ doc: toEditor(to, schema), plugins: [keepShape()] })
      put(state.apply(state.tr.setSelection(TextSelection.near(state.doc.resolve(c % (state.doc.content.size + 1))))), slice)
    }), { numRuns: Number(process.env.RUNS ?? 300) })
  })

  test('a selected box, as elements and as markup', () => {
    const box = select(start('x\n\n:::box{color="red"}\na **b**\n:::'), 'box')
    expect(copy(box).text).toBe(':::box{color="red"}\na **b**\n:::')
    const { slice } = readClipboard(copy(box).html, schema)
    expect(result(put(at(start('one\n\ntwo'), 'one'), slice))).toContain(':::box{color="red"}\na **b**\n:::')
  })

  test('words from a box come without the box, and words stay words', () => {
    const state = start(':::box\nHello *there* you\n:::')
    const words = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 4, 7)))
    expect(copy(words)).toMatchObject({ text: 'llo' })
    expect(result(put(at(start('## a'), 'a'), readClipboard(copy(words).html, schema).slice))).toBe('## allo')
    const more = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 8, 13)))
    expect(copy(more).text).toBe('*there*')
  })

  test('a tab goes beside another tab, or into tabs of its own', () => {
    const tabs = '::::tabs\n:::tab{title="One"}\na\n:::\n\n:::tab{title="Two"}\nb\n:::\n::::'
    const { slice } = readClipboard(copy(select(start(tabs), 'tab')).html, schema)
    expect(result(put(at(start(tabs), 'b'), slice))).toBe('::::tabs\n:::tab{title="One"}\na\n:::\n\n:::tab{title="Two"}\nb\n:::\n\n:::tab{title="One"}\na\n:::\n::::')
    expect(result(put(start(''), slice))).toBe('::::tabs\n:::tab{title="One"}\na\n:::\n::::')
  })
})

describe('into', () => {
  const two = '<p><b>a</b></p><p>b</p>'
  test('code and cells take only words', () => {
    expect(result(put(at(start('```\nx\n```'), 'x'), readClipboard(two, schema).slice))).toBe('```\nxa\nb\n```')
    expect(result(put(at(start('| x | y |\n| - | - |'), 'x'), readClipboard(two, schema).slice))).toBe(canonical('| x**a** b | y |\n| - | - |'))
  })
  test('a paragraph joins with the first and the last', () => {
    expect(result(put(at(start('x y'), 'x'), readClipboard(two, schema).slice))).toBe('x**a**\n\nb y')
    expect(result(put(at(start('x'), 'x'), readText('a\nb\r\n\r\nc', schema)))).toBe('xa\\\nb\n\nc')
  })
})
