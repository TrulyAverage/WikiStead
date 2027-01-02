import { describe, expect, test } from 'vitest'
import {
  checkElementName, checkValue, coreElements, coreRegistry, createRegistry, type Field, findHints, linkOf, normalizeDocument, openRegistry, type OwnElement,
  ownName, type PageDocument, typeOfOwn, validateDocument,
} from '../src/index.ts'

const field = (name: string, kind: Field['kind'] = 'text', rest: Partial<Field> = {}): Field => ({ name, label: name, kind, start: '', help: '', required: false, ...rest })
const card: OwnElement = {
  name: 'character-card', label: 'Character card', about: '', content: true,
  fields: [field('name', 'text', { required: true, label: 'Name' }), field('side', 'choice', { options: ['hero', 'villain'], label: 'Side' }), field('age', 'number', { label: 'Age' })],
}
const divider: OwnElement = { name: 'star-line', label: 'Star line', about: '', content: false, fields: [] }
const registry = createRegistry(coreElements, { elements: [card, divider], kept: ['gone'] })

const page = (...children: PageDocument['children']): PageDocument => ({ version: 1, children })
const own = (name: string, settings: Record<string, unknown> = {}, children?: PageDocument['children']) => ({ type: `own:${name}`, settings, ...(children && { children }) }) as PageDocument['children'][number]
const problems = (document: PageDocument, by = registry) => {
  const result = validateDocument(document, by)
  return result.ok ? [] : result.problems.map(({ message }) => message)
}

describe('names', () => {
  test('the name of an own element is part of its type', () => {
    expect(typeOfOwn('card')).toBe('own:card')
    expect(ownName('own:card')).toBe('card')
    for (const type of ['box', 'own:', 'own:A', 'own:a b', 'own:-a', 'own:a-', 'own:a--b', 'own:own-box', 'own:x', `own:${'a'.repeat(41)}`, 'own:1a']) expect(ownName(type), type).toBeNull()
  })

  test('new elements cannot take names that mean something else', () => {
    for (const name of ['character-card', 'a1', 'a'.repeat(40)]) expect(checkElementName(name), name).toBeNull()
    for (const name of ['', 'a', 'Card', 'card_2', 'own-box', 'a--b']) expect(checkElementName(name), name).toMatch(/letters|characters/)
    for (const name of ['box', 'footnote', 'table', 'text', 'page-list', 'show', 'content', 'new', 'css']) expect(checkElementName(name), name).toMatch(/already/)
  })
})

describe('pages with own elements', () => {
  test('known and kept names are accepted, others are not', () => {
    expect(problems(page(own('character-card', { name: 'Mara' }, [{ type: 'divider' }]), own('gone', { old: '1' })))).toEqual([])
    expect(problems(page(own('charcter-card')))).toEqual(['There is no element called "charcter-card".'])
    expect(problems(page(own('character-card')), coreRegistry)).toHaveLength(1)
    expect(problems(page(own('anything', { at: 'all' })), openRegistry)).toEqual([])
    expect(problems(page({ type: 'own:Not a name' }), openRegistry)).toHaveLength(1)
  })

  test('values that cannot be written are refused', () => {
    const many = Object.fromEntries(Array.from({ length: 61 }, (_, index) => [`f${index}`, '']))
    for (const settings of [{ name: 1 }, { name: true }, { name: null }, { name: 'a\nb' }, { name: 'x'.repeat(2001) }, { Name: 'x' }, { 'a b': 'x' }, { ['x'.repeat(41)]: '' }, many]) {
      expect(problems(page(own('character-card', settings))), JSON.stringify(settings).slice(0, 40)).toHaveLength(1)
    }
    expect(problems(page(own('character-card', { name: 'x'.repeat(2000), constructor: 'y' })))).toEqual([])
  })

  test('values never stop a page because of what the field wants', () => {
    expect(problems(page(own('character-card', { age: 'old', side: 'neither', unknown: 'x' })))).toEqual([])
  })

  test('only blocks go inside, and never into text', () => {
    expect(problems(page({ type: 'paragraph', children: [own('character-card')] }))).toHaveLength(1)
    expect(problems(page(own('character-card', {}, [{ type: 'listItem' }])))).toHaveLength(1)
  })

  test('the values count toward the size of the page', () => {
    const big = page(...Array.from({ length: 260 }, () => own('character-card', { name: 'x'.repeat(2000) })))
    expect(problems(big)).toEqual(['This page is too large.'])
  })

  test('values are kept in the order of the fields, and all of them stay', () => {
    const { children } = normalizeDocument(page(own('character-card', { zeta: '1', age: '', alpha: '2', name: 'Mara' })), registry)
    expect(Object.entries(children[0]!.settings!)).toEqual([['name', 'Mara'], ['age', ''], ['alpha', '2'], ['zeta', '1']])
    expect(Object.keys(normalizeDocument(page(own('character-card', { b: '', a: '' })), openRegistry).children[0]!.settings!)).toEqual(['a', 'b'])
  })

  test('labels are readable even for elements nobody knows', () => {
    expect(registry.get('own:character-card')!.label).toBe('Character card')
    expect(openRegistry.get('own:star-line')!.label).toBe('Star line')
    expect(registry.get('own:gone')!.label).toBe('Gone')
  })
})

describe('values', () => {
  test.each([
    ['text', ['', 'anything'], []],
    ['number', ['', '0', '-3', '12.5'], ['x', '1e5', '1,5', '12345678901', '1.']],
    ['color', ['', 'teal', '#1a7f8e'], ['#fff', 'mauve', 'red;']],
    ['length', ['', '40%', '20rem'], ['40', '5em', '300%']],
    ['toggle', ['', 'true', 'false'], ['yes', '1']],
    ['image', ['', 'mara.png'], ['a/b.png', 'https://a.example/b.png']],
    ['link', ['', 'https://a.example', '/guide:x', 'guide:first-steps', 'home', '#part', 'mailto:a@b.example'], ['two words', '//a.example', '\\x']],
  ] as const)('%s', (kind, good, bad) => {
    for (const value of good) expect(checkValue(field('x', kind), value), value).toBeNull()
    for (const value of bad) expect(checkValue(field('x', kind), value), value).toMatch(/^x /)
  })

  test('a choice is one of its options', () => {
    expect(checkValue(card.fields[1]!, 'hero')).toBeNull()
    expect(checkValue(card.fields[1]!, '')).toBeNull()
    expect(checkValue(card.fields[1]!, 'neither')).toBe('Side must be one of: hero, villain.')
  })

  test('the name of a page is a link to it', () => {
    expect(linkOf('guide:first-steps')).toBe('/guide:first-steps')
    expect(linkOf('javascript:alert(1)')).toBe('/javascript:alert(1)')
    expect(linkOf('https://a.example')).toBe('https://a.example')
    expect(linkOf('//a.example')).toBeNull()
    expect(linkOf('a b')).toBeNull()
    expect(linkOf('')).toBeNull()
  })
})

test('hints say what is odd and where', () => {
  const document = page(
    { type: 'box', children: [own('character-card', { side: 'neither', age: 'old', agee: '4' })] },
    own('star-line', {}, [{ type: 'divider' }]), own('gone', { x: 'y' }), own('character-card', { name: 'Mara', side: 'hero' }),
  )
  expect(findHints(document, [card, divider])).toEqual([
    { path: [0, 0], message: 'Character card has no field called "agee".' },
    { path: [0, 0], message: 'Name is not filled in.' },
    { path: [0, 0], message: 'Side must be one of: hero, villain.' },
    { path: [0, 0], message: 'Age must be a number.' },
    { path: [1], message: 'Star line has no place for content, so what is inside is not shown.' },
    { path: [2], message: 'This wiki has no element called "gone".' },
  ])
})
