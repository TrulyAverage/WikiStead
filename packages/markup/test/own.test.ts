import { coreElements, coreRegistry, createRegistry, type ElementNode, normalizeDocument, openRegistry, type OwnElement } from '@wikistead/document'
import { arbitraryDocument } from '@wikistead/document/testing'
import * as fc from 'fast-check'
import { expect, test } from 'vitest'
import { parseMarkup, serializeMarkup } from '../src/index.ts'

const element = (name: string, content: boolean, ...fields: string[]): OwnElement => ({
  name, label: name, about: '', content, fields: fields.map((name) => ({ name, label: name, kind: name === 'open' ? 'toggle' : 'text', start: '', help: '', required: false })),
})
const registry = createRegistry(coreElements, { elements: [element('character-card', true, 'name', 'open'), element('box', true), element('star-line', false, 'note')], kept: ['gone'] })

const read = (text: string, by = registry) => {
  const result = parseMarkup(text, by)
  if (!result.ok) throw new Error(JSON.stringify(result.problems))
  return result.document.children
}
const write = (...children: ElementNode[]) => serializeMarkup({ version: 1, children }, registry)

test('an own element is written like any other', () => {
  const text = ':::character-card{name="Mara \\"x\\""}\nHello\n:::\n'.replaceAll('\\"', '&quot;')
  const [node] = read(text)
  expect(node).toEqual({ type: 'own:character-card', settings: { name: 'Mara "x"' }, children: [{ type: 'paragraph', children: [{ type: 'text', text: 'Hello' }] }] })
  expect(write(node!)).toBe(text)
})

test('a built-in element keeps its name when a wiki has one that is called the same', () => {
  expect(read(':::box\n:::\n')).toEqual([{ type: 'box' }])
  expect(read(':::own-box\n:::\n')).toEqual([{ type: 'own:box' }])
  expect(write({ type: 'own:box' })).toBe(':::own-box\n:::\n')
  expect(read(':::own-character-card\n:::\n')).toEqual([{ type: 'own:character-card' }])
})

test('an element without a place for content has one line', () => {
  expect(write({ type: 'own:star-line', settings: { note: 'a' } })).toBe('::star-line{note="a"}\n')
  expect(read('::star-line{note="a"}\n')).toEqual([{ type: 'own:star-line', settings: { note: 'a' } }])
  expect(write({ type: 'own:star-line', children: [{ type: 'divider' }] })).toBe(':::star-line\n---\n:::\n')
})

test('an empty value differs from none, and a switch needs no value', () => {
  expect(read('::character-card{name=""}')).toEqual([{ type: 'own:character-card', settings: { name: '' } }])
  expect(write({ type: 'own:character-card', settings: { name: '', open: '' } })).toBe(':::character-card{name="" open}\n:::\n')
})

test('unknown names are mistakes on their line, unless the page already had them', () => {
  expect(parseMarkup('a\n\n:::charcter-card\n:::', registry)).toMatchObject({ ok: false, problems: [{ line: 3, message: 'There is no element called "charcter-card".' }] })
  expect(parseMarkup(':::Card\n:::', registry)).toMatchObject({ ok: false, problems: [{ message: 'There is no element called "Card".' }] })
  expect(parseMarkup(':::character-card\n:::', coreRegistry)).toMatchObject({ ok: false })
  expect(read(':::gone{x="y"}\n:::')).toEqual([{ type: 'own:gone', settings: { x: 'y' } }])
})

test.each([['known elements', registry], ['any elements', openRegistry]])('random pages with %s survive code', async (_, by) => {
  await fc.assert(fc.asyncProperty(arbitraryDocument(by), async (document) => {
    const text = serializeMarkup(document, by)
    const result = parseMarkup(text, by)
    expect(result).toMatchObject({ ok: true })
    if (result.ok) {
      const expected = normalizeDocument(document, by)
      expect(result.document).toEqual(expected)
      expect(serializeMarkup(result.document, by)).toBe(text)
    }
  }), { numRuns: 400 })
})
