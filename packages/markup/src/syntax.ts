import { type ElementRegistry, isOwnName, ownName, typeOfOwn } from '@wikistead/document'
import { directive } from 'micromark-extension-directive'
import { gfmStrikethrough } from 'micromark-extension-gfm-strikethrough'
import { gfmTable } from 'micromark-extension-gfm-table'
import type { Extension } from 'micromark-util-types'
import { inlineElementSyntax } from './inline-syntax.ts'

/** Elements with their own Markdown syntax. They have no `:::` form. */
export const MARKDOWN_ELEMENTS: ReadonlySet<string> = new Set([
  'paragraph', 'heading', 'list', 'listItem', 'quote', 'code', 'divider', 'table', 'tableRow', 'tableCell', 'text', 'break',
])

/** The type that a name after `:::` stands for. Built-in elements come first, and `own-` leads past them. */
export function typeOfName(name: string, registry: ElementRegistry): string {
  if (registry.get(name)) return name
  const own = name.startsWith('own-') ? name.slice(4) : name
  return isOwnName(own) ? typeOfOwn(own) : name
}

/** The name of an element after `:::`. */
export function nameOfType(type: string, registry: ElementRegistry): string {
  const name = ownName(type)
  if (name === null) return type
  return registry.get(name) || MARKDOWN_ELEMENTS.has(name) ? `own-${name}` : name
}

/** Names that may be written inside text as `:name[content]`. These elements cannot have settings yet. */
export function inlineNames(registry: ElementRegistry): string[] {
  return registry.all()
    .filter((element) => element.placement === 'inline' && element.content === 'inline' && !MARKDOWN_ELEMENTS.has(element.type))
    .map((element) => element.type)
}

/**
 * The Markdown dialect. Indented code, link definitions and underlined
 * headings are off, because they surprise people who only typed text or meant a divider.
 */
export function syntaxExtensions(registry: ElementRegistry): Extension[] {
  return [
    { flow: directive().flow, text: inlineElementSyntax(inlineNames(registry)) },
    gfmTable(),
    gfmStrikethrough({ singleTilde: false }),
    { disable: { null: ['codeIndented', 'definition', 'setextUnderline'] } },
  ]
}
