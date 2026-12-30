import { describe, expect, test } from 'vitest'
import { coreElements, coreRegistry, LIMITS, validateDocument } from '../src/index.ts'

const page = (...children: unknown[]) => ({ version: 1, children })
const text = (value: string, marks?: unknown[]) => (marks ? { type: 'text', text: value, marks } : { type: 'text', text: value })
const paragraph = (...children: unknown[]) => ({ type: 'paragraph', children })
const check = (input: unknown) => validateDocument(input, coreRegistry)

function expectProblem(input: unknown, path: number[], message: RegExp) {
  const result = check(input)
  expect(result.ok).toBe(false)
  if (!result.ok) {
    expect(result.problems).toContainEqual({ path, message: expect.stringMatching(message) })
  }
}

function nest(levels: number): unknown {
  let node: Record<string, unknown> = { type: 'box' }
  for (let i = 1; i < levels; i++) node = { type: 'box', children: [node] }
  return page(node)
}

const image = { type: 'image', settings: { file: 'map.png', alt: 'A map', caption: 'Map' } }
const everything = page(
  { type: 'heading', settings: { level: 3 }, children: [text('Title')] },
  paragraph(
    text('a', [{ type: 'bold' }, { type: 'italic' }, { type: 'strike' }, { type: 'code' }]),
    text('b', [{ type: 'link', href: '/page' }]),
    { type: 'break' },
    { type: 'footnote', children: [text('note')] },
  ),
  { type: 'list', settings: { ordered: true, start: 3 }, children: [{ type: 'listItem', children: [paragraph(text('x'))] }] },
  { type: 'quote', children: [paragraph(text('q'))] },
  { type: 'code', settings: { language: 'js' }, children: [text('a\n\tb')] },
  { type: 'divider' },
  { type: 'table', children: [{ type: 'tableRow', children: [{ type: 'tableCell', settings: { align: 'left' }, children: [text('c')] }] }] },
  image,
  { type: 'gallery', children: [image] },
  { type: 'columns', children: [{ type: 'column', settings: { width: '30%' }, children: [{ type: 'divider' }] }] },
  { type: 'box', settings: { title: 'B', color: 'teal' }, children: [] },
  { type: 'infobox', settings: { image: 'a.png' } },
  { type: 'tabs', children: [{ type: 'tab', settings: { title: 'One' } }] },
  { type: 'collapsible', settings: { title: 'More', open: true } },
  { type: 'toc', settings: { depth: 4 } },
)

describe('validateDocument', () => {
  test('accepts a page using every core element', () => {
    const json = JSON.stringify(everything)
    for (const element of coreElements) expect(json).toContain(`"type":"${element.type}"`)
    expect(check(everything)).toEqual({ ok: true, document: everything })
  })

  test('accepts an empty page', () => {
    expect(check(page()).ok).toBe(true)
  })

  test.each([null, undefined, 'x', [], {}, { version: 1 }, { version: 2, children: [] }, { ...page(), extra: 1 }])(
    'refuses a page that is %j', (input) => {
      expectProblem(input, [], /./)
    })

  test.each([null, [], 'x', 4, {}, { type: 5 }, { type: 'box', children: {} }, { type: 'box', settings: [] }, { type: 'box', id: 'x' }])(
    'refuses a node that is %j', (node) => {
      expectProblem(page({ type: 'divider' }, node), [1], /./)
    })

  test('refuses unknown elements and settings', () => {
    expectProblem(page({ type: 'boxx' }), [0], /no element called "boxx"/)
    expectProblem(page({ type: 'constructor' }), [0], /no element called "constructor"/)
    expectProblem(page({ type: 'box', settings: { onclick: 'x' } }), [0], /no setting called "onclick"/)
    expectProblem(page({ type: 'box', settings: { constructor: 'x' } }), [0], /no setting called "constructor"/)
    expectProblem(JSON.parse('{"version":1,"children":[{"type":"box","settings":{"__proto__":"x"}}]}'), [0], /__proto__/)
  })

  test('refuses bad and missing setting values', () => {
    expectProblem(page({ type: 'box', settings: { color: 'red;}' } }), [0], /Color/)
    expectProblem(page({ type: 'collapsible' }), [0], /Title is required/)
    expectProblem(page({ type: 'image', settings: { alt: 'x' } }), [0], /File is required/)
  })

  test('refuses elements in the wrong place', () => {
    expectProblem(page({ type: 'tab', settings: { title: 'x' } }), [0], /inside Tabs/)
    expectProblem(page({ type: 'tabs', children: [paragraph()] }), [0, 0], /Tab/)
    expectProblem(page({ type: 'columns', children: [] }), [0], /at least one/)
    expectProblem(page({ type: 'columns' }), [0], /at least one/)
    expectProblem(page(paragraph({ type: 'box' })), [0, 0], /inside text/)
    expectProblem(page(text('loose')), [0], /inside a paragraph/)
    expectProblem(page({ type: 'break' }), [0], /inside text/)
    expectProblem(page({ type: 'divider', children: [text('x')] }), [0], /cannot contain/)
  })

  test('refuses breaks where text must stay on one line', () => {
    expectProblem(page({ type: 'heading', children: [{ type: 'break' }] }), [0, 0], /line break/i)
    expectProblem(
      page({ type: 'heading', children: [{ type: 'footnote', children: [{ type: 'break' }] }] }), [0, 0, 0], /line break/i)
  })

  test('refuses a footnote inside a footnote', () => {
    const footnote = { type: 'footnote', children: [{ type: 'footnote', children: [text('x')] }] }
    expectProblem(page(paragraph(footnote)), [0, 0, 0], /Footnote/)
  })

  test('code holds only unformatted text', () => {
    expectProblem(page({ type: 'code', children: [text('x', [{ type: 'bold' }])] }), [0, 0], /unformatted/)
    expectProblem(page({ type: 'code', children: [{ type: 'break' }] }), [0, 0], /unformatted/)
  })

  test('refuses bad marks and text', () => {
    expectProblem(page(paragraph(text('x', [{ type: 'bold' }, { type: 'bold' }]))), [0, 0], /twice/)
    expectProblem(page(paragraph(text('x', [{ type: 'blink' }]))), [0, 0], /formatting/)
    expectProblem(page(paragraph(text('x', [{ type: 'bold', href: '/x' }]))), [0, 0], /formatting/)
    expectProblem(page(paragraph(text('x', [{ type: 'link', href: 'javascript:alert(1)' }]))), [0, 0], /link/i)
    expectProblem(page(paragraph(text('x', [{ type: 'link' }]))), [0, 0], /link/i)
    expectProblem(page(paragraph(text('a\u0000b'))), [0, 0], /invisible/)
    expectProblem(page(paragraph(text('\ufeffb'))), [0, 0], /invisible/)
    expectProblem(page(paragraph(text('a\ud800'))), [0, 0], /invisible/)
    expectProblem(page(paragraph({ type: 'text', text: 5 })), [0, 0], /./)
  })

  test('reports several problems at once', () => {
    const result = check(page({ type: 'boxx' }, { type: 'divider' }, { type: 'collapsible' }))
    expect(!result.ok && result.problems.map((p) => p.path)).toEqual([[0], [2]])
  })

  test('limits nesting without crashing', () => {
    expect(check(nest(LIMITS.depth)).ok).toBe(true)
    expectProblem(nest(LIMITS.depth + 1), [], /nested too deeply/)
    expectProblem(nest(100_000), [], /nested too deeply/)
  })

  test('counts the cells a table will have once its rows are filled up', () => {
    const cells = (count: number) => Array.from({ length: count }, () => ({ type: 'tableCell' }))
    const table = (columns: number, rows: number) => page({
      type: 'table',
      children: [{ type: 'tableRow', children: cells(columns) }, ...Array.from({ length: rows }, () => ({ type: 'tableRow', children: cells(1) }))],
    })
    expect(check(table(100, 400)).ok).toBe(true)
    expectProblem(table(20_000, 4_900), [], /too large/)
  })

  test('counts link addresses as text', () => {
    const link = { type: 'text', text: 'a', marks: [{ type: 'link', href: `/${'a'.repeat(1900)}` }] }
    expectProblem(page(paragraph(...Array.from({ length: 300 }, () => link))), [], /too large/)
  })

  test('limits the number of nodes and amount of text', () => {
    const dividers = (count: number) => page(...Array.from({ length: count }, () => ({ type: 'divider' })))
    expect(check(dividers(50_000)).ok).toBe(true)
    expectProblem(dividers(50_001), [], /too large/)
    expectProblem(page(paragraph(text('x'.repeat(LIMITS.textLength + 1)))), [], /too large/)
  })
})
