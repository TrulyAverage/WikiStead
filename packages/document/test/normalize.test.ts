import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { coreElements, coreRegistry, normalizeDocument, validateDocument, type ElementNode, type PageNode } from '../src/index.ts'
import { arbitraryDocument } from '../src/testing.ts'

const normalize = (...children: ElementNode[]) => normalizeDocument({ version: 1, children }, coreRegistry).children
const text = (value: string, ...marks: ('bold' | 'italic' | 'code' | 'strike')[]): PageNode =>
  marks.length ? { type: 'text', text: value, marks: marks.map((type) => ({ type })) } : { type: 'text', text: value }
const paragraph = (...children: PageNode[]): ElementNode => ({ type: 'paragraph', children })
const list = (settings: ElementNode['settings'], ...labels: string[]): ElementNode => ({
  type: 'list', settings, children: labels.map((label) => ({ type: 'listItem', children: [paragraph(text(label))] })),
})
const cell = (value: string, align?: string): ElementNode => ({
  type: 'tableCell', ...(align && { settings: { align } }), ...(value && { children: [text(value)] }),
})
const row = (...children: ElementNode[]): ElementNode => ({ type: 'tableRow', children })

describe('normalizeDocument', () => {
  test('removes default settings and empty fields', () => {
    expect(normalize({ type: 'box', settings: { border: 'none', spacing: 'medium', title: '' }, children: [] })).toEqual([{ type: 'box' }])
    expect(normalize({ type: 'infobox', settings: { align: 'left' } })).toEqual([{ type: 'infobox', settings: { align: 'left' } }])
    expect(normalize(paragraph({ type: 'text', text: 'a', marks: [] }))).toEqual([paragraph(text('a'))])
  })

  test('orders settings as declared', () => {
    const [box] = normalize({ type: 'box', settings: { width: '40%', title: 'T' } })
    expect(Object.keys(box!.settings!)).toEqual(['title', 'width'])
  })

  test('orders marks, joins equal neighbors and removes empty text', () => {
    expect(normalize(paragraph(text('a', 'code', 'bold'), text('', 'italic'), text('b', 'bold', 'code'), text('c')))).toEqual([
      paragraph(text('ab', 'bold', 'code'), text('c')),
    ])
  })

  test('keeps neighboring links to different pages apart', () => {
    const link = (value: string, href: string): PageNode => ({ type: 'text', text: value, marks: [{ type: 'link', href }] })
    expect(normalize(paragraph(link('a', '/x'), link('b', '/y')))).toEqual([paragraph(link('a', '/x'), link('b', '/y'))])
  })

  test('turns line breaks and tabs into spaces, except in code', () => {
    expect(normalize(paragraph(text('a\nb\tc')))).toEqual([paragraph(text('a b c'))])
    expect(normalize({ type: 'code', children: [text('a\n'), text('\tb')] })).toEqual([{ type: 'code', children: [text('a\n\tb')] }])
  })

  test('removes breaks at the edges, then empty paragraphs and footnotes', () => {
    expect(normalize(paragraph({ type: 'break' }, text('a'), { type: 'break' }, text('b'), { type: 'break' }))).toEqual([
      paragraph(text('a'), { type: 'break' }, text('b')),
    ])
    expect(normalize(paragraph({ type: 'break' }), paragraph({ type: 'footnote' }), { type: 'divider' })).toEqual([{ type: 'divider' }])
  })

  test('removes empty headings', () => {
    expect(normalize({ type: 'heading', settings: { level: 3 } }, { type: 'divider' })).toEqual([{ type: 'divider' }])
  })

  test('joins neighboring lists of the same kind, even when an empty paragraph separated them', () => {
    expect(normalize(list({ ordered: true, start: 3 }, 'a'), paragraph(), list({ ordered: true, start: 9 }, 'b'))).toEqual([
      list({ ordered: true, start: 3 }, 'a', 'b'),
    ])
    expect(normalize(list({ ordered: true }, 'a'), list(undefined, 'b'))).toHaveLength(2)
  })

  test('removes the first number from unordered lists', () => {
    expect(normalize(list({ start: 5 }, 'a'))[0]!.settings).toBeUndefined()
  })

  test('pads table rows and copies alignment from the header row', () => {
    const table = { type: 'table', children: [row(cell('a', 'right')), row(cell('b', 'left'), cell('c', 'center'))] }
    expect(normalize(table)).toEqual([
      { type: 'table', children: [row(cell('a', 'right'), cell('')), row(cell('b', 'right'), cell('c'))] },
    ])
  })

  test('does not change its input', () => {
    const input = paragraph(text('a', 'code', 'bold'), text('b'))
    const before = structuredClone(input)
    normalize(input)
    expect(input).toEqual(before)
  })

  test('random pages: normalizing gives a valid page, and doing it twice changes nothing', async () => {
    await fc.assert(fc.property(arbitraryDocument(coreRegistry), (document) => {
      const once = normalizeDocument(document, coreRegistry)
      expect(validateDocument(once, coreRegistry)).toMatchObject({ ok: true })
      expect(normalizeDocument(once, coreRegistry)).toEqual(once)
    }), { numRuns: 1000 })
  })
})

describe('arbitraryDocument', () => {
  test('makes valid pages that use every element and setting', async () => {
    const seen = new Set<string>()
    const visit = (node: PageNode) => {
      seen.add(node.type)
      if (node.type === 'text') return
      const { settings, children } = node as ElementNode
      for (const name of Object.keys(settings ?? {})) seen.add(`${node.type}.${name}`)
      children?.forEach(visit)
    }
    for (const document of await fc.sample(arbitraryDocument(coreRegistry), { numRuns: 1500, seed: 1 })) {
      expect(validateDocument(document, coreRegistry)).toMatchObject({ ok: true })
      document.children.forEach(visit)
    }
    const expected = coreElements.flatMap((e) => [e.type, ...Object.keys(e.settings).map((name) => `${e.type}.${name}`)])
    expect(expected.filter((name) => !seen.has(name))).toEqual([])
  })
})
