import { coreRegistry, type ElementNode, normalizeDocument, type PageNode, validateDocument } from '@wikistead/document'
import { arbitraryDocument } from '@wikistead/document/testing'
import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { compareContents } from '../src/compare.ts'
import { mergeContents } from '../src/merge.ts'
import type { Content } from '../src/versions.ts'

const text = (value: string, ...marks: ('bold' | 'italic')[]): PageNode =>
  ({ type: 'text', text: value, ...(marks.length && { marks: marks.map((type) => ({ type })) }) })
const p = (value: string): ElementNode => ({ type: 'paragraph', children: [text(value)] })
const page = (children: (string | ElementNode)[], more: Partial<Content> = {}): Content =>
  ({ title: 'Tides', tags: [], theme: null, document: { version: 1, children: children.map((child) => typeof child === 'string' ? p(child) : child) }, ...more })
const settled = (...values: string[]) => ({ kind: 'settled', elements: values.map(p) })

const contents = fc.record({
  title: fc.constantFrom('Tides', 'Moon'),
  tags: fc.subarray(['a', 'b', 'c']),
  theme: fc.constantFrom(null, 'a', 'b'),
  document: arbitraryDocument(coreRegistry).map((document) => normalizeDocument(document, coreRegistry)),
})

describe('merging', () => {
  const base = page(['1', '2', '3', '4', '5'])
  const merged = (mine: string[], theirs: string[]) => {
    const result = mergeContents(base, page(mine), page(theirs))
    return result.ok ? result.content.document.children.map((element) => (element.children![0] as { text: string }).text).join(' ') : result.parts
  }

  test('changes to different elements are combined', () => {
    expect(merged(['one', '2', '3', '4', '5'], ['1', '2', '3', '4', 'five'])).toBe('one 2 3 4 five')
    expect(merged(['1', '3', '4', '5'], ['1', '2', '3', '4', '5', '6'])).toBe('1 3 4 5 6')
  })

  test('changes to neighbors are combined', () => {
    expect(merged(['1', 'two', '3', '4', '5'], ['1', '2', 'three', '4', '5'])).toBe('1 two three 4 5')
  })

  test('the same change twice is no conflict', () => {
    expect(merged(['1', '2', 'x', '3', '4', '5'], ['1', '2', 'x', '3', '4', '5'])).toBe('1 2 x 3 4 5')
  })

  test('different changes to one element are left to the person', () => {
    expect(merged(['1', 'two', '3', '4', '5'], ['1', 'zwei', 'drei', '4', '5'])).toEqual([
      settled('1'), { kind: 'conflict', mine: [p('two')], theirs: [p('zwei')] }, settled('drei', '4', '5'),
    ])
  })

  test('changing and deleting an element, and adding at one place, are conflicts', () => {
    expect(merged(['1', '3', '4', '5'], ['1', 'zwei', '3', '4', '5'])).toEqual([
      settled('1'), { kind: 'conflict', mine: [], theirs: [p('zwei')] }, settled('3', '4', '5'),
    ])
    expect(merged(['1', '2', '3', '4', '5', 'a'], ['1', '2', '3', '4', '5', 'b'])).toEqual([
      settled('1', '2', '3', '4', '5'), { kind: 'conflict', mine: [p('a')], theirs: [p('b')] },
    ])
  })

  test('tags are combined, titles only if one side changed them', () => {
    const start = page(['1'], { tags: ['a', 'b'] })
    expect(mergeContents(start, page(['1'], { tags: ['b', 'c'], title: 'Moon' }), page(['1'], { tags: ['a', 'b', 'd'] })))
      .toEqual({ ok: true, content: page(['1'], { tags: ['b', 'c', 'd'], title: 'Moon' }) })
    expect(mergeContents(start, page(['1'], { title: 'Moon' }), page(['2'], { title: 'Sun' })))
      .toEqual({ ok: false, title: { mine: 'Moon', theirs: 'Sun' }, tags: [], theme: null, parts: [settled('2')] })
    expect(mergeContents(start, page(['1'], { theme: 'a' }), page(['2'], { tags: start.tags }))).toMatchObject({ ok: true, content: { theme: 'a' } })
    expect(mergeContents(start, page(['1'], { theme: 'a', tags: start.tags }), page(['2'], { theme: 'b', tags: start.tags }))).toMatchObject({ ok: false, theme: { mine: 'a', theirs: 'b' }, parts: [settled('2')] })
  })

  test('the order of stored keys does not matter', () => {
    const box = (settings: ElementNode['settings']): ElementNode => ({ type: 'box', settings })
    const result = mergeContents(page([box({ color: 'red', border: 'thin' })]), page([box({ border: 'thin', color: 'red' })]), page([box({ color: 'teal', border: 'thin' })]))
    expect(result).toMatchObject({ ok: true, content: page([box({ color: 'teal', border: 'thin' })]) })
  })

  test('merging with an unchanged side gives the other side', async () => {
    await fc.assert(fc.property(contents, contents, (base, other) => {
      expect(mergeContents(base, base, other)).toEqual({ ok: true, content: other })
      expect(mergeContents(base, other, base)).toEqual({ ok: true, content: other })
      expect(mergeContents(base, other, other)).toEqual({ ok: true, content: other })
    }), { numRuns: 300 })
  })

  test('a merged page is valid and conflicts keep everything', async () => {
    await fc.assert(fc.property(contents, contents, contents, (base, mine, theirs) => {
      const result = mergeContents(base, mine, theirs)
      if (result.ok) expect(validateDocument(result.content.document, coreRegistry).ok).toBe(true)
      else {
        const all = JSON.stringify(result.parts)
        for (const element of mine.document.children) {
          if (![...base.document.children, ...theirs.document.children].some((other) => JSON.stringify(other) === JSON.stringify(element))) {
            expect(all).toContain(JSON.stringify(element))
          }
        }
      }
    }), { numRuns: 300 })
  })
})

describe('comparing', () => {
  test('a page has no differences from itself', async () => {
    await fc.assert(fc.property(contents, (content) => {
      const { title, tags, rows } = compareContents(content, structuredClone(content))
      expect(title).toBeNull()
      expect(tags).toEqual({ added: [], removed: [] })
      expect(rows.filter((row) => row.kind !== 'same')).toEqual([])
    }), { numRuns: 300 })
  })

  test('any other page has some', async () => {
    await fc.assert(fc.property(contents, contents, (before, after) => {
      fc.pre(JSON.stringify(before.document) !== JSON.stringify(after.document))
      const different = (a: Content, b: Content) => compareContents(a, b).rows.some((row) => row.kind !== 'same')
      expect(different(before, after)).toBe(true)
      expect(different(after, before)).toBe(true)
    }), { numRuns: 500 })
  })

  test('shows words, settings, title and tags', () => {
    const box = (color: string, ...children: ElementNode[]): ElementNode => ({ type: 'box', settings: { color, title: 'Moon' }, children })
    expect(compareContents(
      page(['Same', box('red', p('High water at noon')), 'Gone'], { tags: ['a', 'b'] }),
      page(['Same', box('teal', p('High water at night')), { type: 'divider' }], { title: 'The tides', tags: ['b', 'c'] }),
    )).toEqual({
      title: { before: 'Tides', after: 'The tides' },
      tags: { added: ['c'], removed: ['a'] },
      theme: null,
      rows: [
        { kind: 'same', count: 1 },
        { kind: 'changed', label: 'Box', settings: [{ label: 'Color', before: 'red', after: 'teal' }], words: [], formatting: false },
        {
          kind: 'changed', label: 'Paragraph', settings: [], formatting: false,
          words: [{ kind: 'same', text: 'High water at ' }, { kind: 'removed', text: 'noon' }, { kind: 'added', text: 'night' }],
        },
        { kind: 'removed', label: 'Paragraph', settings: [], text: 'Gone' },
        { kind: 'added', label: 'Divider', settings: [], text: '' },
      ],
    })
  })

  test('names settings that went back to their default and toggles', () => {
    const list = (settings: ElementNode['settings']): ElementNode => ({ type: 'collapsible', settings: { title: 'More', ...settings } })
    expect(compareContents(page([list({ open: true, border: 'thick' })]), page([list({ width: '40%' })])).rows).toEqual([{
      kind: 'changed', label: 'Collapsible section', words: [], formatting: false, settings: [
        { label: 'Open at first', before: 'yes', after: 'no' }, { label: 'Border', before: 'thick', after: 'none' }, { label: 'Width', before: '', after: '40%' },
      ],
    }])
  })

  test('sees formatting and link addresses when the words are the same', () => {
    const linked = (href: string): ElementNode => ({ type: 'paragraph', children: [{ type: 'text', text: 'moon', marks: [{ type: 'link', href }] }] })
    expect(compareContents(page(['moon']), page([{ type: 'paragraph', children: [text('moon', 'bold')] }])).rows)
      .toEqual([{ kind: 'changed', label: 'Paragraph', settings: [], words: [{ kind: 'same', text: 'moon' }], formatting: true }])
    expect(compareContents(page([linked('/moon')]), page([linked('/sun')])).rows).toEqual([{
      kind: 'changed', label: 'Paragraph', settings: [{ label: 'Link', before: '/moon', after: '/sun' }], words: [{ kind: 'same', text: 'moon' }], formatting: false,
    }])
  })

  test('list items and table rows are one row each', () => {
    const item = (...children: ElementNode[]): ElementNode => ({ type: 'listItem', children })
    const cell = (value: string): ElementNode => ({ type: 'tableCell', children: [text(value)] })
    const row = (...values: string[]): ElementNode => ({ type: 'tableRow', children: values.map(cell) })
    const rows = compareContents(page([]), page([{ type: 'list', children: [item(p('one')), item(p('two'))] }, { type: 'table', children: [row('a', 'b')] }])).rows
    expect(rows).toMatchObject([
      { label: 'List', text: '' }, { label: 'List item', text: 'one' }, { label: 'List item', text: 'two' },
      { label: 'Table', text: '' }, { label: 'Table row', text: 'a | b' },
    ])
  })
})
