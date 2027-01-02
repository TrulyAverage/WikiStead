import { checkElementName } from '@wikistead/document'
import { expect, test } from 'vitest'
import { changedElementParts, checkFields, ELEMENT_STARTERS, type ElementContent, looseFields, mergeElementContent, parseTemplate, serializeTemplate, suggestElementName } from '../src/index.ts'

const base: ElementContent = ELEMENT_STARTERS.card

test.each(Object.entries(ELEMENT_STARTERS))('the example %s has no mistakes', (_, { fields, code }) => {
  expect(checkFields(fields)).toEqual({ ok: true, fields })
  const result = parseTemplate(code, fields, { elements: [], kept: [] })
  expect(result).toMatchObject({ ok: true, hints: [] })
  if (result.ok) expect(serializeTemplate(result.document)).toBe(code)
})

test('two people can change different parts', () => {
  const mine = { ...base, label: 'Person' }, theirs = { ...base, css: 'p { top: 0 }', fields: base.fields.slice(1) }
  expect(mergeElementContent(base, mine, theirs)).toEqual({ content: { ...theirs, label: 'Person' }, changed: ['fields', 'css'], conflicts: [] })
  expect(mergeElementContent(base, { ...base, css: 'a' }, theirs)).toMatchObject({ content: { css: 'a', fields: theirs.fields }, conflicts: ['css'] })
  expect(mergeElementContent(base, theirs, theirs).conflicts).toEqual([])
})

test('the order of keys and space at the end are no change', () => {
  const turned = base.fields.map((field) => Object.fromEntries(Object.entries(field).reverse())) as unknown as ElementContent['fields']
  expect(changedElementParts(base, { ...base, fields: turned, code: `${base.code}\n\n` })).toEqual([])
  expect(changedElementParts(base, { ...base, fields: base.fields.toReversed() })).toEqual(['fields'])
})

test('unfinished fields are kept in their form', () => {
  expect(looseFields([{ name: 'A B', kind: 'nope', start: 5, options: ['x'] }, null, { kind: 'choice', options: 'x', help: 'h\0' }])).toEqual([
    { name: 'A B', label: '', kind: 'text', start: '', help: '', required: false }, { name: '', label: '', kind: 'choice', start: '', help: 'h', required: false, options: [] },
  ])
  expect(looseFields(Array.from({ length: 99 }, () => ({})))).toHaveLength(31)
  expect(looseFields('x')).toEqual([])
})

test('names for code come from what people see', () => {
  for (const [label, name] of [['Character card', 'character-card'], ['Überschrift!', 'uberschrift'], ['概要', 'element'], ['3D model', 'd-model'], ['Own-box', 'box'], ['x'.repeat(60), 'x'.repeat(36)], ['', 'element']] as const) {
    expect(suggestElementName(label)).toBe(name)
  }
  expect(suggestElementName('Box', (name) => checkElementName(name) !== null)).toBe('box-2')
  expect(suggestElementName('Card', (name) => ['card', 'card-2'].includes(name))).toBe('card-3')
})
