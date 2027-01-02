import type { Field } from '@wikistead/document'
import { expect, test } from 'vitest'
import { parseTemplate, serializeTemplate } from '../src/index.ts'

const field = (name: string, kind: Field['kind'] = 'text', rest: Partial<Field> = {}): Field => ({ name, label: name, kind, start: '', help: '', required: false, ...rest })
export const FIELDS = [
  field('name'), field('portrait', 'image'), field('side', 'choice', { options: ['hero', 'villain'] }), field('side-color', 'color'), field('size', 'length'),
  field('homepage', 'link'), field('secret', 'toggle'), field('age', 'number'),
]
const parse = (source: string) => parseTemplate(source, FIELDS, { elements: [], kept: [] })
const problems = (source: string) => {
  const result = parse(source)
  return result.ok ? [] : result.problems.map(({ line, message }) => `${line}: ${message}`)
}
const hints = (source: string) => {
  const result = parse(source)
  if (!result.ok) throw new Error(JSON.stringify(result.problems))
  return result.hints.map(({ line, message }) => `${line}: ${message}`)
}

const CARD = `:::infobox{title="[name]" image="[portrait]" color="[side-color]" width="[size]"}
**Side:** [side]

:::show{when="homepage"}
[Read more about [name]]([homepage])
:::

:::show{when="side" is="hero"}
A hero!
:::
:::

[content]
`.replace(':::infobox', '::::infobox').replace('A hero!\n:::\n:::', 'A hero!\n:::\n::::')

test('the card from the design is read without a word, and written back the same', () => {
  const result = parse(CARD)
  expect(result).toMatchObject({ ok: true, hints: [], content: true })
  if (result.ok) expect(serializeTemplate(result.document)).toBe(CARD)
})

test('brackets in text stay plain, unless they would be a link', () => {
  for (const text of ['[name] and **[side]**\n', '[name]\\(x)\n', '- [name]\n', '## [name]\n', '`[name]`\n', '```\n[name]\n```\n', '[[name]](/x)\n', 'Two [name][side]\n']) {
    const result = parse(text)
    expect(result.ok, text).toBe(true)
    if (result.ok) expect(serializeTemplate(result.document)).toBe(text)
  }
})

test('there is one place for content, in a paragraph of its own', () => {
  expect(parse('a')).toMatchObject({ content: false })
  expect(parse(':::box\n[content]\n:::')).toMatchObject({ content: true })
  expect(problems('[content]\n\n[content]')).toEqual(['3: There can only be one place for content.'])
  expect(hints('Before [content]')).toEqual(['1: [content] only works as a paragraph of its own.'])
})

test('mistakes lead to their line', () => {
  expect(problems('a\n\n:::box{color="[name]"}\n:::')).toEqual(['3: The color of a box needs a field for colors. "name" is one for text.'])
  expect(problems(':::box{color="[nope]"}\n:::')).toEqual(['1: There is no field called "nope".'])
  expect(problems(':::show{when="nope"}\n:::')).toEqual(['1: There is no field called "nope".'])
  expect(problems(':::show{when="side" is="neither"}\n:::')).toEqual(['1: "side" is never "neither". It can be: hero, villain.'])
  expect(problems(':::show\n:::')).toEqual(['1: Field is required.'])
  expect(problems('[x]([name])')).toEqual([])
  expect(problems('[x]([secret])')).toEqual(['1: A link needs a field for links. "secret" is one for yes or no.'])
  expect(problems('[x]([nope])')).toEqual(['1: There is no field called "nope".'])
  expect(problems('::nothing')).toEqual(['1: There is no element called "nothing".'])
})

test('brackets that match no field are pointed out', () => {
  expect(hints('a [nmae] b\n\n:::box{title="[titel]"}\n:::\n\n`[code]` and [Some Text] and [1]')).toEqual(['1: There is no field called "nmae", so [nmae] stays as it is.', '3: There is no field called "titel", so [titel] stays as it is.', '6: There is no field called "code", so [code] stays as it is.'])
  expect(hints('![x]([portrait].png)')).toEqual(['1: [portrait] is not filled in here. The image must be [portrait] and nothing else.'])
  expect(hints('```\n[nope]\n```')).toEqual([])
})
