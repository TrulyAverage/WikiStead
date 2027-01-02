import {
  LIMITS, normalizeDocument, ownName, TOO_LARGE, type ElementDeclaration, type ElementNode, type ElementRegistry, type Mark, type PageDocument, type PageNode, type SettingValue, type TextNode,
} from '@wikistead/document'
import type { BlockContent, InlineCode, ListItem, PhrasingContent, Root, RootContent, TableRow, Text } from 'mdast'
import type { ContainerDirective, LeafDirective, TextDirective } from 'mdast-util-directive'
import { gfmStrikethroughToMarkdown } from 'mdast-util-gfm-strikethrough'
import { gfmTableToMarkdown } from 'mdast-util-gfm-table'
import { defaultHandlers, toMarkdown, type Handle, type Options } from 'mdast-util-to-markdown'
import { inlineNames, nameOfType } from './syntax.ts'

/** Writes a page as markup. Reading the result with `parseMarkup` gives back the same page in canonical form. */
export function serializeMarkup(document: PageDocument, registry: ElementRegistry): string {
  const { children } = normalizeDocument(document, registry)
  const writer = new Writer(registry)
  const root: Root = { type: 'root', children: children.map((node) => writer.block(node)) }
  return toMarkdown(root, options(registry))
}

/**
 * Returns a problem when the page's markup would be too long for `parseMarkup`, or null. Escaping can make markup much
 * longer than the page itself. Check this before saving a page, so that the code editor can always open it.
 */
export function checkMarkupSize(document: PageDocument, registry: ElementRegistry): string | null {
  return serializeMarkup(document, registry).length > LIMITS.markupLength ? TOO_LARGE : null
}

function options(registry: ElementRegistry): Options {
  return {
    bullet: '-',
    rule: '-',
    listItemIndent: 'one',
    resourceLink: true,
    extensions: [
      gfmTableToMarkdown({ tablePipeAlign: false }),
      gfmStrikethroughToMarkdown(),
      {
        handlers: { ...(registry.template ? { text: writeWithFields } : {}), containerDirective: writeContainer, leafDirective: writeLeaf, textDirective: writeInline, inlineCode: writeCode },
        unsafe: [
          { atBreak: true, character: ':', after: ':' },
          { character: ':', after: `(?:${inlineNames(registry).join('|')})\\[`, inConstruct: 'phrasing' },
          // An address in angle brackets would become a link.
          { character: '<', after: "[#-'*+\\-.0-9=^_`{|}~]", inConstruct: 'phrasing' },
          // Inside a footnote, a backtick in a link address would look like the start of inline code.
          { character: '`', inConstruct: ['destinationRaw', 'destinationLiteral'] },
          { character: '[', inConstruct: 'textDirectiveLabel' },
          { character: ']', inConstruct: 'textDirectiveLabel' },
        ],
      },
    ],
  }
}

class Writer {
  private readonly registry: ElementRegistry

  constructor(registry: ElementRegistry) {
    this.registry = registry
  }

  block(node: PageNode): RootContent {
    const { type, settings = {}, children = [] } = node as ElementNode
    switch (type) {
      case 'paragraph':
        return { type: 'paragraph', children: this.inline(children) }
      case 'heading':
        return { type: 'heading', depth: (settings.level ?? 2) as 2, children: this.inline(children) }
      case 'list': {
        const spread = children.some((item) => !isCompact(item as ElementNode))
        const items = children.map((item): ListItem => ({ type: 'listItem', spread, children: this.blocks(item) }))
        return { type: 'list', ordered: settings.ordered === true, start: (settings.start ?? 1) as number, spread, children: items }
      }
      case 'quote':
        return { type: 'blockquote', children: this.blocks(node) }
      case 'code':
        return { type: 'code', lang: (settings.language as string | undefined) ?? null, value: (children[0] as TextNode | undefined)?.text ?? '' }
      case 'divider':
        return { type: 'thematicBreak' }
      case 'table':
        return this.table(children as ElementNode[])
      default:
        return this.directive(node as ElementNode)
    }
  }

  private blocks(node: PageNode): BlockContent[] {
    return ((node as ElementNode).children ?? []).map((child) => this.block(child) as BlockContent)
  }

  private table(rows: ElementNode[]): RootContent {
    const header = (rows[0]?.children ?? []) as ElementNode[]
    return {
      type: 'table',
      align: header.map((cell) => (cell.settings?.align ?? null) as 'left' | null),
      children: rows.map((row): TableRow => ({
        type: 'tableRow',
        children: (row.children as ElementNode[]).map((cell) => ({ type: 'tableCell', children: keepOuterSpaces(this.inline(cell.children ?? [])) })),
      })),
    }
  }

  private directive(node: ElementNode): ContainerDirective | LeafDirective {
    const declaration = this.registry.get(node.type)
    const attributes = writeSettings(node, declaration)
    const name = nameOfType(node.type, this.registry)
    if (declaration?.content === 'none' || (declaration?.own?.content === false && !node.children?.length)) {
      return { type: 'leafDirective', name, attributes, children: [] }
    }
    return { type: 'containerDirective', name, attributes, children: this.blocks(node) }
  }

  /**
   * Turns text with sets of marks into nested formatting. At each step the mark that covers the most text becomes
   * the outer one, so shared formatting is written once.
   */
  private inline(nodes: PageNode[]): PhrasingContent[] {
    const result: PhrasingContent[] = []
    let index = 0
    while (index < nodes.length) {
      const node = nodes[index]!
      if (node.type !== 'text') {
        result.push(this.inlineElement(node as ElementNode))
        index++
        continue
      }
      const { text, marks = [] } = node as TextNode
      const outer = marks.filter((mark) => mark.type !== 'code')
      if (outer.length === 0) {
        result.push(marks.length > 0 ? { type: 'inlineCode', value: text } : { type: 'text', value: text })
        index++
        continue
      }
      const spans = outer.map((mark) => ({ mark, end: spanEnd(nodes, index, mark) }))
      const { mark, end } = spans.reduce((best, span) => (span.end > best.end ? span : best))
      const inner = nodes.slice(index, end).map((covered) => withoutMark(covered as TextNode, mark))
      result.push(wrap(mark, this.inline(inner)))
      index = end
    }
    return result
  }

  private inlineElement(node: ElementNode): PhrasingContent {
    if (node.type === 'break') return { type: 'break' }
    return { type: 'textDirective', name: node.type, children: this.inline(node.children ?? []) }
  }
}

/** Items holding only a paragraph, optionally with a simple nested list, need no blank lines between them. */
function isCompact(item: ElementNode): boolean {
  const [first, second, ...rest] = (item.children ?? []) as ElementNode[]
  if (!first || !second) return true
  return rest.length === 0 && first.type === 'paragraph' && second.type === 'list' && startsWithParagraph(second)
}

/** A nested list whose first item starts with anything else, or nothing, is misread right after a paragraph. */
function startsWithParagraph(list: ElementNode): boolean {
  const firstItem = list.children?.[0] as ElementNode | undefined
  return firstItem?.children?.[0]?.type === 'paragraph'
}

/** Table cells lose spaces at their edges, so the outermost ones are written as character references. */
function keepOuterSpaces(nodes: PhrasingContent[]): PhrasingContent[] {
  const space: PhrasingContent = { type: 'html', value: '&#x20;' }
  const result = [...nodes]
  const first = result[0]
  if (first?.type === 'text' && first.value.startsWith(' ')) {
    result.splice(0, 1, space, { type: 'text', value: first.value.slice(1) })
  }
  const last = result.at(-1)
  if (last?.type === 'text' && last.value.endsWith(' ')) {
    result.splice(-1, 1, { type: 'text', value: last.value.slice(0, -1) }, space)
  }
  return result
}

function spanEnd(nodes: PageNode[], start: number, mark: Mark): number {
  let end = start + 1
  while (end < nodes.length && hasMark(nodes[end]!, mark)) end++
  return end
}

function hasMark(node: PageNode, mark: Mark): boolean {
  return node.type === 'text' && ((node as TextNode).marks ?? []).some((other) => isSameMark(other, mark))
}

function isSameMark(first: Mark, second: Mark): boolean {
  return first.type === 'link' ? second.type === 'link' && first.href === second.href : first.type === second.type
}

function withoutMark(node: TextNode, mark: Mark): TextNode {
  return { ...node, marks: node.marks!.filter((other) => !isSameMark(other, mark)) }
}

function wrap(mark: Mark, children: PhrasingContent[]): PhrasingContent {
  switch (mark.type) {
    case 'link':
      return { type: 'link', url: mark.href, children: children as [] }
    case 'bold':
      return { type: 'strong', children }
    case 'italic':
      return { type: 'emphasis', children }
    default:
      return { type: 'delete', children }
  }
}

/** Null stands for a name without a value. */
function writeSettings(node: ElementNode, declaration?: ElementDeclaration): Record<string, string | null> {
  const own = ownName(node.type) !== null
  const written = (value: SettingValue, name: string) => {
    if (value !== '') return value === true ? null : String(value)
    // An empty text is a value of its own, but a switch needs none.
    return own && declaration?.own?.fields.find((field) => field.name === name)?.kind !== 'toggle' ? '' : null
  }
  return Object.fromEntries(Object.entries(node.settings ?? {}).map(([name, value]) => [name, written(value, name)]))
}

function writeAttributes(attributes: ContainerDirective['attributes']): string {
  const parts = Object.entries(attributes ?? {}).map(([name, value]) =>
    typeof value === 'string' ? `${name}="${value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"` : name)
  return parts.length > 0 ? `{${parts.join(' ')}}` : ''
}

/** Brackets around the name of a field need no backslash, except where they would be read as a link. */
const writeWithFields: Handle & { peek?: Handle } = (node: Text, _parent, state, info) => {
  const text = state.safe(node.value, info)
  if (state.stack.includes('textDirectiveLabel')) return text
  return text.replace(/(?<!\\)((?:\\\\)*)\\\[([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\\?\](?!\()/g, '$1[$2]')
}

/** In tables a pipe has to be escaped even inside code. See `tableCodeFromMarkdown` for the matching rule. */
const writeCode: Handle & { peek?: Handle } = (node: InlineCode, parent, state) => {
  const code = defaultHandlers.inlineCode(node, parent, state)
  return state.stack.includes('tableCell') ? code.replace(/(\\*)\|/g, '$1$1\\|') : code
}

writeCode.peek = () => '`'

const writeContainer: Handle = (node: ContainerDirective, _parent, state, info) => {
  const exit = state.enter('containerDirective')
  const content = node.children.length > 0 ? `${state.containerFlow(node, state.createTracker(info).current())}\n` : ''
  exit()
  const longest = Math.max(2, ...Array.from(content.matchAll(/^[\s>]*(:{3,})/gm), (match) => match[1]!.length))
  const fence = ':'.repeat(longest + 1)
  return `${fence}${node.name}${writeAttributes(node.attributes)}\n${content}${fence}`
}

const writeLeaf: Handle = (node: LeafDirective) => `::${node.name}${writeAttributes(node.attributes)}`

const writeInline: Handle & { peek?: Handle } = (node: TextDirective, _parent, state, info) => {
  const exit = state.enter('textDirectiveLabel')
  const content = state.containerPhrasing(node, { ...info, before: '[', after: ']' })
  exit()
  return `:${node.name}[${content}]`
}
writeInline.peek = () => ':'
