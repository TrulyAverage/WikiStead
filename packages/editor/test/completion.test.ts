import { CompletionContext } from '@codemirror/autocomplete'
import { EditorState } from '@codemirror/state'
import { coreElements, createRegistry } from '@wikistead/document'
import { ELEMENT_STARTERS } from '@wikistead/elements'
import { expect, test } from 'vitest'
import { completeElements } from '../src/completion.ts'

const { label, about, fields } = ELEMENT_STARTERS.card
const complete = completeElements(createRegistry(coreElements, { elements: [{ name: 'card', label, about, fields, content: true }, { name: 'table', label: 'Our table', about: '', fields: [], content: false }], kept: [] }))
/** What is offered where the bar stands. */
function at(text: string, explicit = false) {
  const pos = text.indexOf('|')
  const found = complete(new CompletionContext(EditorState.create({ doc: text.replace('|', '') }), pos, explicit))
  return found && { from: pos - found.from, names: found.options.map(({ label }) => label) }
}

test('names of elements come after the colons', () => {
  const found = at('Text\n\n:::ca|')!
  expect(found.from).toBe(2)
  expect(found.names.slice(0, 2)).toEqual(['card', 'own-table'])
  expect(found.names).toEqual(expect.arrayContaining(['box', 'infobox', 'column']))
  for (const name of ['paragraph', 'table', 'footnote']) expect(found.names).not.toContain(name)
  // Enter after the end of an element or after a whole name starts a new line.
  for (const text of [':::|', ':::card|']) {
    expect(at(text), text).toBeNull()
    expect(at(text, true)!.names).toContain('card')
  }
  for (const text of ['Text |', ': |', 'a :::ca|', '```|']) expect(at(text), text).toBeNull()
})

test('fields that are not filled in yet come after the bracket', () => {
  expect(at(':::card{|')).toEqual({ from: 0, names: ['name', 'portrait', 'side', 'color', 'first-seen', 'link'] })
  expect(at(':::card{name="Mara } L" color="" si|')).toEqual({ from: 2, names: ['portrait', 'side', 'first-seen', 'link'] })
  expect(at(':::box{|')!.names).toContain('border')
  expect(at(':::card{name="a"}|')).toBeNull()
  expect(at(':::nothing{|')!.names).toEqual([])
})

test('values that can be chosen come after the quotation mark', () => {
  expect(at(':::card{side="|')).toEqual({ from: 0, names: ['Hero', 'Villain', 'Bystander'] })
  expect(at(':::card{name="a" color="te|')!.names).toContain('teal')
  expect(at(':::box{border="|')!.names).toEqual(['none', 'thin', 'thick'])
  expect(at(':::card{name="|')).toBeNull()
})
