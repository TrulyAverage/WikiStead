import { readFileSync } from 'node:fs'
import { coreElements, createRegistry, type ElementNode, type Field, FIELD_KINDS, findHints, OWN_LIMITS } from '@wikistead/document'
import { MOST_ELEMENT_CODE, MOST_ELEMENT_CSS } from '@wikistead/core'
import { checkFields, fillElements, MOST_FIELDS, parseTemplate, shownRegistry } from '@wikistead/elements'
import { parseMarkup, serializeMarkup } from '@wikistead/markup'
import { compileCss, isStable, isStableProperty } from '@wikistead/theme'
import { expect, test } from 'vitest'
import { MOST_ELEMENTS } from '../../../packages/core/src/elements.ts'
import { KINDS } from '../src/lib/element/form.ts'

const text = readFileSync(new URL('../../../docs/elements.md', import.meta.url), 'utf8')
const examples = text.slice(text.indexOf('## Examples'), text.indexOf('## Limits')).split('\n### ').slice(1)
const block = (example: string, title: string) => example.match(new RegExp(`^${title}:\n\n\`\`\`\\w+\n([^]*?)\n\`\`\``, 'm'))?.[1]

function fieldsOf(example: string): Field[] {
  const rows = [...example.matchAll(/^\| ([^|]+) \| `([^`]+)` \| ([^|:]+)(?:: ([^|]+))? \| ([^|]*?) ?\|$/gm)]
  const result = checkFields(rows.map(([, label, name, kind, options, start]) => ({
    name, label, kind: FIELD_KINDS.find((key) => KINDS[key] === kind!.trim()), help: '', required: false, start: start === 'No' ? 'false' : start, ...(options && { options: options.trim().split(', ') }),
  })))
  if (!result.ok) throw new Error(JSON.stringify(result.problems))
  return result.fields
}

test.each(examples.map((example) => [example.split('\n')[0]!, example]))('the example "%s" works as the document says', (_, example) => {
  const fields = fieldsOf(example)
  expect(fields.length).toBeGreaterThan(0)
  const template = parseTemplate(block(example, 'Code')!, fields, { elements: [], kept: [] })
  if (!template.ok) throw new Error(JSON.stringify(template.problems))
  expect(template.hints).toEqual([])
  const css = block(example, 'CSS') ?? ''
  expect(compileCss(css, { within: 'ws-in-example' })).toMatchObject({ problems: [] })
  for (const [name] of css.matchAll(/(?<=\.)ws-[a-z]+(-[a-z]+)*/g)) expect(isStable(name), name).toBe(true)
  for (const [name] of css.matchAll(/--ws-[a-z-]+/g)) expect(isStableProperty(name), name).toBe(true)

  const source = block(example, 'On a page')!
  const name = /^:::([a-z-]+)/.exec(source)![1]!
  const element = { name, label: 'Example', about: '', fields, content: template.content }
  const page = parseMarkup(source, createRegistry(coreElements, { elements: [element], kept: [] }))
  if (!page.ok) throw new Error(JSON.stringify(page.problems))
  expect(findHints(page.document, [element])).toEqual([])
  const [shown] = fillElements(page.document, () => ({ ...element, document: template.document })).children
  expect(serializeMarkup({ version: 1, children: shown!.children as ElementNode[] }, shownRegistry).trim()).toBe(block(example, 'What people see'))
})

test('the document names every kind of field and the limits that are in force', () => {
  const kinds = [...text.slice(text.indexOf('| Kind |'), text.indexOf('A start value')).matchAll(/^\| ([^|-]+?) \|/gm)].map(([, kind]) => kind)
  expect(kinds).toEqual(['Kind', ...FIELD_KINDS.map((kind) => KINDS[kind])])
  for (const [what, limit] of [['Elements of a wiki', MOST_ELEMENTS], ['Fields of an element', MOST_FIELDS], ['What people fill in for a field', OWN_LIMITS.valueLength], ['Code of an element', MOST_ELEMENT_CODE], ['CSS of an element', MOST_ELEMENT_CSS]] as const) {
    expect(text).toContain(`| ${what} | ${limit.toLocaleString('en')}`)
  }
})
