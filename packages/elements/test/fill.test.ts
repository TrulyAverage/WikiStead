import { coreElements, createRegistry, type ElementNode, type Field, isText, openRegistry, type PageDocument, type PageNode, validateDocument } from '@wikistead/document'
import { arbitraryDocument } from '@wikistead/document/testing'
import { parseMarkup, serializeMarkup } from '@wikistead/markup'
import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { fillElements, namesIn, parseTemplate, serializeTemplate, shownRegistry, type Template, templateRegistry } from '../src/index.ts'

const field = (name: string, kind: Field['kind'] = 'text', rest: Partial<Field> = {}): Field => ({ name, label: name, kind, start: '', help: '', required: false, ...rest })

function make(name: string, source: string, fields: Field[] = []): Template {
  const result = parseTemplate(source, fields, 'any')
  if (!result.ok) throw new Error(JSON.stringify(result.problems))
  return { name, label: name.charAt(0).toUpperCase() + name.slice(1), about: '', fields, content: result.content, document: result.document }
}
const page = (source: string): PageDocument => {
  const result = parseMarkup(source, createRegistry(coreElements, { elements: [], kept: ['card', 'inner', 'outer', 'gone', 'aa', 'bb', 'e1', 'e2', 'e3', 'e4', 'e5', 'e6'] }))
  if (!result.ok) throw new Error(JSON.stringify(result.problems))
  return result.document
}
const fill = (source: string, ...templates: Template[]) => fillElements(page(source), (name) => templates.find((template) => template.name === name) ?? null)
/** What one element on a page shows, as code. */
const shows = (source: string, ...templates: Template[]) => {
  const [frame] = fill(source, ...templates).children
  return serializeMarkup({ version: 1, children: (frame!.children ?? []) as ElementNode[] }, shownRegistry).trim()
}
const textOf = (nodes: PageNode[]): string => nodes.map((node) => (isText(node) ? node.text : `${Object.values(node.settings ?? {}).join(' ')} ${textOf(node.children ?? [])}`)).join('')

const card = make('card', `::::infobox{title="[name]" image="[portrait]" color="[side-color]"}
**Side:** [side]

:::show{when="homepage"}
[About [name]]([homepage])
:::
::::

[content]`, [
  field('name'), field('portrait', 'image'), field('side', 'choice', { options: ['hero', 'villain'], start: 'hero' }), field('side-color', 'color', { start: 'teal' }), field('homepage', 'link'),
])

describe('filling in', () => {
  test('every field', () => {
    expect(fill(':::card{name="Mara" portrait="mara.png" side="villain" side-color="#112233" homepage="guide:mara"}\nHello\n:::', card).children[0]!.type).toBe('own:card')
    expect(shows(':::card{name="Mara" portrait="mara.png" side="villain" side-color="#112233" homepage="guide:mara"}\nHello\n:::', card))
      .toBe(':::infobox{title="Mara" image="mara.png" color="#112233"}\n**Side:** villain\n\n[About Mara](/guide:mara)\n:::\n\nHello')
  })

  test('no field, which shows what it starts with', () => {
    expect(shows('::card', card)).toBe(':::infobox{color="teal"}\n**Side:** hero\n:::')
  })

  test('a value that does not fit counts as not given, and an empty one as empty', () => {
    expect(shows('::card{side-color="mauve" side="neither" nope="x"}', card)).toBe(':::infobox{color="teal"}\n**Side:** hero\n:::')
    expect(shows('::card{side-color="" side=""}', card)).toBe(':::infobox\n**Side:**&#x20;\n:::')
  })

  test('values are never read as code or as another field', () => {
    const plain = make('card', '[a1] and **[b1]**[a1]', [field('a1'), field('b1')])
    const value = '<script>x</script> ](/x) ::: [b1] **y**'
    const [frame] = fillElements({ version: 1, children: [{ type: 'own:card', settings: { a1: value, b1: 'B' } }] }, () => plain).children
    expect(textOf(frame!.children!)).toBe(` ${value} and B${value}`)
  })

  test('a field in a block of code stays as it is', () => {
    expect(shows('::card{a1="x"}', make('card', '```\n[a1]\n```\n\n`[a1]`', [field('a1')]))).toBe('```\n[a1]\n```\n\n`x`')
  })

  test('links that lead nowhere leave their text', () => {
    const link = make('card', '[**Go** there]([to]) or [there](/guide:[to])', [field('to', 'link')])
    expect(shows('::card{to="two words"}', link)).toBe('**Go** there or there'.replace('or there', 'or [there](/guide:)'))
    expect(shows('::card{to="https://a.example"}', link)).toBe('[**Go** there](https://a.example) or [there](/guide:https%3A%2F%2Fa.example)')
    expect(shows('::card{to="javascript:x"}', link)).toContain('(/javascript:x)')
  })

  test('switches and numbers', () => {
    const more = make('card', ':::collapsible{title="More: [open] [n1]" open="[open]"}\na\n:::\n\n::toc{depth="[n1]"}', [field('open', 'toggle'), field('n1', 'number')])
    expect(shows('::card{open n1="4"}', more)).toBe(':::collapsible{title="More: Yes 4" open}\na\n:::\n\n::toc{depth="4"}')
    expect(shows('::card{open="false" n1="99"}', more)).toBe(':::collapsible{title="More: No 99"}\na\n:::\n\n::toc')
  })

  test('what cannot be empty goes, or gets a name', () => {
    const empty = make('card', '![Her]([pic])\n\n::::gallery\n![A]([pic])\n::::\n\n:::collapsible{title="[t1]"}\na\n:::\n\n## [t1]', [field('pic', 'image'), field('t1')])
    expect(shows('::card', empty)).toBe(':::collapsible{title="Collapsible section"}\na\n:::')
    expect(shows('::card{pic="a.png" t1="T"}', empty)).toContain('::image{file="a.png" alt="A"}')
  })

  test('show', () => {
    const show = make('card', `:::show{when="name"}
named
:::

:::show{when="side" is="hero"}
hero
:::

::::show{when="secret"}
secret

:::show{when="name"}
both
:::
::::`, [field('name'), field('side', 'choice', { options: ['hero', 'villain'] }), field('secret', 'toggle')])
    expect(shows('::card', show)).toBe('')
    expect(shows('::card{name=" "}', show)).toBe('')
    expect(shows('::card{name="x" side="hero" secret="true"}', show)).toBe('named\n\nhero\n\nsecret\n\nboth')
    expect(shows('::card{side="villain" secret="false"}', show)).toBe('')
    expect(shows('::card{secret}', show)).toBe('secret')
  })
})

describe('elements in elements', () => {
  const inner = make('inner', '*[what]*\n\n[content]', [field('what')])

  test('values and content are handed on', () => {
    const outer = make('outer', ':::inner{what="[name]!"}\nBefore\n\n[content]\n:::', [field('name')])
    expect(shows(':::outer{name="[what]"}\n:::inner{what="[name]"}\n:::\n:::'.replace(':::outer', '::::outer').replace(/:::$/, '::::'), outer, inner)).toBe(
      ':::inner\n*\\[what]!*\n\nBefore\n\n:::inner\n*\\[name]*\n:::\n:::'.replace(/^:::inner/, '::::inner').replace(/:::$/, '::::'))
  })

  test('one that is gone keeps its words', () => {
    const [notice] = fill(':::gone{name="Mara" empty="" side="hero"}\nHello\n:::').children
    expect(notice!.type).toBe('notice')
    expect(notice!.settings).toEqual({ title: 'Gone', text: 'This wiki has no element called "gone".' })
    expect(serializeMarkup({ version: 1, children: notice!.children as ElementNode[] }, shownRegistry)).toBe('- **name:** Mara\n- **side:** hero\n\nHello\n')
  })

  test('circles and long chains end in a notice', () => {
    const aa = make('aa', 'A\n\n::bb'), bb = make('bb', 'B\n\n::aa')
    expect(JSON.stringify(fill('::aa', aa, bb))).toContain('Aa contains itself')
    const chain = [1, 2, 3, 4, 5, 6].map((n) => make(`e${n}`, n === 6 ? 'end' : `::e${n + 1}`))
    expect(JSON.stringify(fill('::e1', ...chain))).toContain('E6 is inside too many other elements.')
    expect(JSON.stringify(fill('::e2', ...chain))).toContain('end')
  })

  test('a former name still leads to the element', () => {
    const now = { ...make('inner', '[content]'), formerNames: ['outer', 'gone'] }
    expect(fillElements(page(':::outer\nx\n:::'), () => now).children).toMatchObject([{ type: 'own:inner', settings: { former: 'outer gone' } }])
    const circle = { ...make('inner', '::outer'), formerNames: ['outer'] }
    expect(JSON.stringify(fillElements(page('::inner'), () => circle))).toContain('contains itself')
  })

  test('the same element inside its own content is no circle', () => {
    expect(JSON.stringify(fill('::::inner{what="1"}\n:::inner{what="2"}\n:::\n::::', inner))).not.toContain('notice')
  })
})

describe('limits', () => {
  const count = (nodes: PageNode[]): number => nodes.reduce((sum, node) => sum + 1 + (isText(node) ? 0 : count(node.children ?? [])), 0)

  test('a small page cannot become a huge one', () => {
    const big = make('card', Array.from({ length: 300 }, (_, index) => `part ${index}`).join('\n\n'))
    const source = page(Array.from({ length: 200 }, () => '::card').join('\n\n'))
    fillElements(source, () => big)
    const start = performance.now()
    const filled = fillElements(source, () => big)
    expect(performance.now() - start).toBeLessThan(50)
    expect(count(filled.children)).toBeLessThan(52_000)
    expect(filled.children.at(-1)).toMatchObject({ type: 'notice', settings: { text: 'This page is too large to show all of its elements.' } })
    expect(filled.children[0]!.type).toBe('own:card')
  })

  test('long values count each time they are shown', () => {
    const echo = make('card', '[t1]'.repeat(1000), [field('t1')])
    const filled = fillElements({ version: 1, children: [{ type: 'own:card', settings: { t1: 'x'.repeat(2000) } }] }, () => echo)
    expect(filled.children[0]!.type).toBe('notice')
  })

  test('each level multiplies, and still ends', () => {
    const ten = (n: number) => make(`e${n}`, n === 5 ? 'x' : Array.from({ length: 30 }, () => `::e${n + 1}`).join('\n\n'))
    const start = performance.now()
    const filled = fill('::e1\n\nafter', ...[1, 2, 3, 4, 5].map(ten))
    expect(performance.now() - start).toBeLessThan(200)
    expect(count(filled.children)).toBeLessThan(60_000)
    expect(JSON.stringify(filled.children.at(-1))).toContain('after')
  })

  test('what people wrote inside stays when the element does not fit', () => {
    const big = make('card', `${'x'.repeat(90_000)}\n\n[content]`)
    const filled = fill(Array.from({ length: 8 }, (_, index) => `:::card\ncontent ${index}\n:::`).join('\n\n'), big)
    expect(filled.children.at(-1)!.type).toBe('notice')
    expect(JSON.stringify(filled)).toContain('content 7')
  })
})

test('a page without own elements comes back as it is', () => {
  const document = page('Hello\n\n:::box\na\n:::')
  expect(fillElements(document, () => null)).toBe(document)
  expect(namesIn(document)).toEqual([])
  expect(namesIn(page('::card\n\n:::box\n::inner\n\n::card\n:::'))).toEqual(['card', 'inner'])
})

test('random elements and values always give a page that can be shown', async () => {
  const names = ['side-color', 'id', 'class', 'x2', 'show', 'word']
  const fields = names.flatMap((name) => (['text', 'color', 'image', 'link', 'toggle', 'length'] as const).map((kind) => field(name, kind)))
  const template = arbitraryDocument(templateRegistry('any'))
  await fc.assert(fc.asyncProperty(arbitraryDocument(openRegistry), fc.array(template, { maxLength: 3 }), fc.shuffledSubarray(fields, { maxLength: 4 }), async (document, documents, some) => {
    const own = some.filter(({ name }, index) => some.findIndex((other) => other.name === name) === index)
    const templates = documents.map((document, index): Template => ({ name: ['box', 'own', 'a1'][index]!, label: 'X', about: '', content: false, fields: own, document }))
    const filled = fillElements(document, (name) => templates.find((template) => template.name === name) ?? null)
    const result = validateDocument(filled, shownRegistry)
    if (!result.ok && !/too deeply|too large/.test(result.problems[0]!.message)) expect(result.problems).toEqual([])
    for (const type of ['show']) expect(JSON.stringify(filled)).not.toContain(`"type":"${type}"`)
  }), { numRuns: 300 })
})

test('random elements survive code', async () => {
  await fc.assert(fc.asyncProperty(arbitraryDocument(templateRegistry('any')), async (document) => {
    const source = serializeTemplate(document)
    const result = parseMarkup(source, templateRegistry('any'))
    expect(result).toMatchObject({ ok: true })
    if (result.ok) expect(serializeTemplate(result.document)).toBe(source)
  }), { numRuns: 400 })
})
