import * as fc from 'fast-check'
import { checkHref } from './links.ts'
import { ownName, typeOfOwn } from './own.ts'
import { checkSetting, hasForbiddenCharacters, PALETTE } from './settings.ts'
import type {
  ElementDeclaration, ElementNode, ElementRegistry, Mark, OwnElement, PageDocument, PageNode, SettingDeclaration, SettingValue,
} from './types.ts'

const NESTING = 4

const TOKENS = [
  'word', 'a', 'x y', ' ', '  ', '*', '**', '_', '__', '~', '~~', '`', '``', '[', ']', '(', ')', '](', '<', '>', '&', '&amp;',
  '\\', ':', '::', ':::', '#', '# ', '|', '{', '}', '{a="b"}', '"', "'", '!', '![', '+', '+ ', '-', '- ', '---', '1. ', '1) ', '=',
  'Re:Zero', '10:30', 'note:this', ':footnote[x]', ':::box', '<b>', '<!--', 'https://a.example', 'a@b.example', '概要', 'Ünï',
  'العربية', '🎉', '👩‍👩‍👧', '\u00a0', '\u200b', '.', ',', '$', '^', '%', '/',
]

const text = fc.oneof(
  { weight: 4, arbitrary: fc.array(fc.constantFrom(...TOKENS), { maxLength: 6 }).map((tokens) => tokens.join('')) },
  { weight: 1, arbitrary: fc.string({ unit: 'grapheme-ascii', maxLength: 12 }) },
  { weight: 1, arbitrary: fc.string({ unit: 'binary', maxLength: 6 }).filter((value) => !hasForbiddenCharacters(value)) },
)
const inlineText = fc.oneof({ weight: 9, arbitrary: text }, { weight: 1, arbitrary: fc.tuple(text, text).map((t) => t.join('\n')) })
const codeText = fc
  .array(fc.oneof(text, fc.constantFrom('>'.repeat(45), ':'.repeat(45), '\n- - a', '\n', '\n\n', '\t', '    ', '```', '````\n', '~~~', '\n:::\n', '\n> ')), { maxLength: 5 })
  .map((parts) => parts.join(''))

const href = fc
  .oneof(
    fc.constantFrom('/', '/guide:first-steps', '#part', '/page#part', 'mailto:a@b.example', 'https://a.example/(x)?a=1&copy;=2'),
    text.map((value) => `/${value}`),
    text.map((value) => `https://a.example/${value}`),
  )
  .filter((value) => checkHref(value) === null)

const marks: fc.Arbitrary<Mark[]> = fc
  .tuple(fc.subarray(['bold', 'italic', 'strike', 'code'] as const), fc.option(href, { freq: 3 }))
  .map(([simple, link]): Mark[] => [...simple.map((type) => ({ type })), ...(link === null ? [] : [{ type: 'link' as const, href: link }])])
  .chain((list) => fc.shuffledSubarray(list, { minLength: list.length }))

const textNode: fc.Arbitrary<PageNode> = fc.oneof(
  inlineText.map((value) => ({ type: 'text', text: value })),
  fc.record({ type: fc.constant('text' as const), text: inlineText, marks }),
)

/** Makes valid pages that are not necessarily in canonical form, using every element of the registry. */
export function arbitraryDocument(registry: ElementRegistry): fc.Arbitrary<PageDocument> {
  const elements = registry.all()
  const names = registry.get(typeOfOwn('any-name')) ? ['character-card', 'box', 'own', 'a1'] : registry.own().map(({ name }) => name)
  const blocks = [...elements.filter((element) => element.placement === 'block'), ...names.map((name) => registry.get(typeOfOwn(name))!)]

  function element(declaration: ElementDeclaration, nesting: number): fc.Arbitrary<ElementNode> {
    return fc
      .tuple(ownName(declaration.type) === null ? settings(declaration.settings) : values(declaration.own), children(declaration, nesting))
      .map(([values, nodes]) => ({ type: declaration.type, settings: values, ...(nodes && { children: nodes }) }))
  }

  function children(declaration: ElementDeclaration, nesting: number): fc.Arbitrary<PageNode[] | undefined> {
    const { content } = declaration
    if (content === 'none') return fc.constant(undefined)
    if (content === 'plain') {
      return fc.array(codeText.map((value) => ({ type: 'text', text: value })), { maxLength: 2 })
    }
    if (content === 'inline') return inline(declaration.allowsBreaks ?? true, [])
    if (content === 'blocks') return nesting >= NESTING ? fc.constant([]) : blockList(nesting + 1)
    const options = content.only.map((type) => element(registry.get(type)!, nesting))
    return fc.array(fc.oneof(...options), { minLength: content.min, maxLength: content.min + 2 })
  }

  function inline(allowsBreaks: boolean, within: string[]): fc.Arbitrary<PageNode[]> {
    const others = elements
      .filter((e) => e.placement === 'inline' && !within.includes(e.type) && (allowsBreaks || e.type !== 'break'))
      .map((e): fc.Arbitrary<PageNode> => {
        if (e.content !== 'inline') return element(e, 0)
        const inner = inline(allowsBreaks && (e.allowsBreaks ?? true), [...within, e.type])
        return fc.tuple(settings(e.settings), inner).map(([values, nodes]) => ({ type: e.type, settings: values, children: nodes }))
      })
    return fc.array(
      fc.oneof({ weight: 5, arbitrary: textNode }, ...others.map((arbitrary) => ({ weight: 1, arbitrary }))), { maxLength: 5 })
  }

  function blockList(nesting: number): fc.Arbitrary<ElementNode[]> {
    const options = blocks.map((declaration) => ({
      weight: declaration.type === 'paragraph' ? 4 : 1,
      arbitrary: element(declaration, nesting),
    }))
    return fc.array(fc.oneof(...options), { maxLength: nesting === 1 ? 4 : 2 })
  }

  return blockList(1).map((nodes) => ({ version: 1, children: nodes }))
}

/** What people filled in for an own element, and some values that no field asks for. */
function values(own?: OwnElement): fc.Arbitrary<Record<string, SettingValue>> {
  const names = [...own?.fields.map(({ name }) => name) ?? [], 'side-color', 'id', 'class', 'x2']
  return fc.dictionary(fc.constantFrom(...names), fc.oneof(fc.constantFrom('', 'true'), text), { maxKeys: 4, noNullPrototype: true })
}

function settings(declarations: Record<string, SettingDeclaration>): fc.Arbitrary<Record<string, SettingValue>> {
  const names = Object.keys(declarations)
  const required = names.filter((name) => {
    const declaration = declarations[name]!
    return 'required' in declaration && declaration.required
  })
  const model = Object.fromEntries(names.map((name) => [name, setting(declarations[name]!)]))
  return fc.record(model, { requiredKeys: required, noNullPrototype: true }) as fc.Arbitrary<Record<string, SettingValue>>
}

function setting(declaration: SettingDeclaration): fc.Arbitrary<SettingValue> {
  const values = settingValues(declaration)
  return values.filter((value) => checkSetting(declaration, value) === null)
}

function settingValues(declaration: SettingDeclaration): fc.Arbitrary<SettingValue> {
  switch (declaration.kind) {
    case 'text':
      return declaration.required ? text.map((value) => `T${value}`) : text
    case 'image':
      return fc.oneof(fc.constant('map.png'), text.map((value) => `${value.replace(/[/\\]/g, '')}.png`))
    case 'number':
      return fc.integer({ min: declaration.min, max: declaration.max })
    case 'choice':
      return fc.constantFrom(...declaration.options)
    case 'color':
      return fc.constantFrom('', ...PALETTE, '#12ab9F')
    case 'length':
      return fc.constantFrom('', '40%', '12.5rem', '200px')
    case 'toggle':
      return fc.boolean()
  }
}
