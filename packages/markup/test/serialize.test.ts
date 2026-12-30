import { coreRegistry, normalizeDocument, type ElementNode, type PageDocument, type PageNode } from '@wikistead/document'
import { arbitraryDocument } from '@wikistead/document/testing'
import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { checkMarkupSize, parseMarkup, serializeMarkup } from '../src/index.ts'

const RUNS = Number(process.env.RUNS ?? 2000)

const page = (...children: ElementNode[]): PageDocument => ({ version: 1, children })
const paragraph = (...children: PageNode[]): ElementNode => ({ type: 'paragraph', children })
const text = (value: string, ...marks: ('bold' | 'italic' | 'strike' | 'code')[]): PageNode =>
  marks.length ? { type: 'text', text: value, marks: marks.map((type) => ({ type })) } : { type: 'text', text: value }
const link = (value: string, href: string, ...marks: ('bold' | 'italic')[]): PageNode => ({
  type: 'text', text: value, marks: [{ type: 'link', href }, ...marks.map((type) => ({ type }))],
})

function expectRoundTrip(document: PageDocument) {
  const markup = serializeMarkup(document, coreRegistry)
  const result = parseMarkup(markup, coreRegistry)
  expect(result, markup).toMatchObject({ ok: true })
  if (!result.ok) return
  expect(result.document, markup).toEqual(normalizeDocument(document, coreRegistry))
  expect(serializeMarkup(result.document, coreRegistry)).toBe(markup)
}

const write = (...children: ElementNode[]) => serializeMarkup(page(...children), coreRegistry)

describe('exact output', () => {
  test('ordinary text is written as it reads', () => {
    for (const value of ['Re:Zero at 10:30', 'A (b) [c] d_e 5 * 3 = 15', 'Q&A, it\'s 50% + 1!', 'a:b[c]']) {
      expect(write(paragraph(text(value)))).not.toMatch(/&#|\\[:().,'%=+!]/)
    }
    expect(write(paragraph(text('Re:Zero at 10:30, note:this')))).toBe('Re:Zero at 10:30, note:this\n')
  })

  test('formatting', () => {
    expect(write(paragraph(
      text('a '), text('b', 'bold'), text(' '), text('c', 'italic'), text(' '), text('d', 'strike'), text(' '), text('e', 'code'), text(' '), link('f', '/g'),
    ))).toBe('a **b** *c* ~~d~~ `e` [f](/g)\n')
  })

  test('formatting shared by neighbors is written once', () => {
    expect(write(paragraph(link('a ', '/x'), link('b', '/x', 'bold')))).toBe('[a **b**](/x)\n')
    expect(write(paragraph(text('a ', 'bold'), text('b', 'bold', 'italic')))).toBe('**a _b_**\n')
  })

  test('the info box from the design', () => {
    expect(write({
      type: 'infobox', settings: { width: '40%', border: 'thick', color: 'teal', phone: 'stack' },
      children: [paragraph(text('Founded:', 'bold'), text(' 2026'))],
    })).toBe(':::infobox{color="teal" border="thick" width="40%"}\n**Founded:** 2026\n:::\n')
  })

  test('nested elements get a longer outer fence', () => {
    expect(write({ type: 'box', children: [{ type: 'box', children: [paragraph(text('a'))] }, paragraph(text('b'))] }))
      .toBe('::::box\n:::box\na\n:::\n\nb\n::::\n')
  })

  test('toggles, numbers and elements without content', () => {
    expect(write({ type: 'collapsible', settings: { title: 'More', open: true } }, { type: 'toc', settings: { depth: 4 } }))
      .toBe(':::collapsible{title="More" open}\n:::\n\n::toc{depth="4"}\n')
  })

  test('lists, quotes, code, tables and footnotes', () => {
    const item = (value: string): ElementNode => ({ type: 'listItem', children: [paragraph(text(value))] })
    const cell = (value: string, align?: string): ElementNode => ({ type: 'tableCell', settings: align ? { align } : {}, children: [text(value)] })
    expect(write(
      { type: 'list', children: [item('a'), item('b')] },
      { type: 'list', settings: { ordered: true, start: 3 }, children: [item('a'), item('b')] },
      { type: 'quote', children: [paragraph(text('q'))] },
      { type: 'code', settings: { language: 'js' }, children: [text('a\nb')] },
      { type: 'divider' },
      { type: 'table', children: [{ type: 'tableRow', children: [cell('a'), cell('b', 'right')] }, { type: 'tableRow', children: [cell('c'), cell('d')] }] },
      paragraph(text('x'), { type: 'footnote', children: [text('n')] }),
    )).toBe([
      '- a\n- b', '3. a\n4. b', '> q', '```js\na\nb\n```', '---', '| a | b |\n| - | -: |\n| c | d |', 'x:footnote[n]',
    ].join('\n\n') + '\n')
  })
})

test('checkMarkupSize refuses pages whose markup could not be read again', () => {
  const image = (caption: string): ElementNode => ({ type: 'image', settings: { file: 'a.png', caption } })
  expect(checkMarkupSize(page(image('a')), coreRegistry)).toBeNull()
  expect(checkMarkupSize(page(...Array.from({ length: 900 }, () => image('"'.repeat(500)))), coreRegistry)).toBe('This page is too large.')
})

describe('round trip', () => {
  test.each<[string, ElementNode[]]>([
    ['bold text with spaces at the edges', [paragraph(text('x'), text(' a ', 'bold'), text('y'))]],
    ['bold touching italic', [paragraph(text('a', 'bold'), text('b', 'italic'), text('c'))]],
    ['overlapping formatting', [paragraph(text('a', 'bold'), text('b', 'bold', 'italic'), text('c', 'italic'))]],
    ['bold inside a link', [paragraph(link('a', '/x', 'bold'), link('b', '/x'))]],
    ['touching links', [paragraph(link('a', '/x'), link('b', '/y'))]],
    ['code holding backticks', [paragraph(text('``` a `', 'code'))]],
    ['code holding only a space', [paragraph(text(' ', 'code'))]],
    ['text that looks like blocks', ['- a', '1. a', '# a', '> a', '| a |', '---', '```', ':::', ':::box', '::toc', '    a', '<b>', '[a]: /b']
      .map((value) => paragraph(text(value)))],
    ['text that looks like blocks after a break', [':::', '# a', '- a', '---', '===', '1. a']
      .map((value) => paragraph(text('x'), { type: 'break' }, text(value)))],
    ['text that looks like a footnote or link', [paragraph(text(':footnote[x] [a](/b) ![c](d) &amp; \\* https://a.example a@b.example'))]],
    ['footnotes holding brackets', [paragraph({ type: 'footnote', children: [text(']('), text('[`]', 'code'), text('`]'), link('x', '/a]b')] })]],
    ['a long footnote full of brackets', [paragraph({ type: 'footnote', children: [text(']'.repeat(3000))] })]],
    ['spaces and pipes in table cells', [{ type: 'table', children: [{ type: 'tableRow', children: [
      { type: 'tableCell', children: [text(' - ')] },
      { type: 'tableCell', children: [text('\\|\\\\|\\', 'code'), text('\\|')] },
    ] }] }]],
    ['a nested list starting with an empty nested list', [{ type: 'list', children: [{ type: 'listItem', children: [
      paragraph(text('a')),
      { type: 'list', children: [{ type: 'listItem', children: [{ type: 'list', children: [{ type: 'listItem' }] }] }] },
    ] }] }]],
    ['code with long runs of markers, inside a box', [{ type: 'box', children: [
      { type: 'code', children: [text(['>'.repeat(50), ':'.repeat(50), `${'+ '.repeat(50)}a`, '> ```', '```', ':::box'].join('\n'))] },
    ] }]],
    ['addresses in angle brackets', [paragraph(text('<^a@b.example> <1@b.example> <https://a.example>'))]],
    ['an element marker after a no-break space', [paragraph(text('\u00a0:::box'))]],
    ['text ending like a footnote before a link', [paragraph(text('a:footnote'), link('x', '/y'))]],
    ['empty elements', [{ type: 'heading' }, { type: 'quote' }, { type: 'code' }, { type: 'list', children: [{ type: 'listItem' }] }]],
    ['settings with quotes and braces', [{ type: 'box', settings: { title: '"a" {b} \'c\' &amp; ]' } }]],
    ['a list item starting with an element', [{ type: 'list', children: [{ type: 'listItem', children: [{ type: 'box' }, { type: 'divider' }] }] }]],
  ])('%s', (_name, children) => {
    expectRoundTrip(page(...children))
  })

  test('random pages', async () => {
    await fc.assert(fc.property(arbitraryDocument(coreRegistry), expectRoundTrip), { numRuns: RUNS })
  }, 600_000)
})
