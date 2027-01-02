import {
  LIMITS, normalizeDocument, TOO_LARGE, validateDocument,
  type ElementDeclaration, type ElementNode, type ElementRegistry, type Mark, type PageDocument, type PageNode, type Settings,
  type SettingValue,
} from '@wikistead/document'
import type { Code, InlineCode, Nodes, Paragraph, PhrasingContent, RootContent, Table } from 'mdast'
import { directiveFromMarkdown, type ContainerDirective, type LeafDirective } from 'mdast-util-directive'
import { fromMarkdown, type Extension as FromMarkdownExtension } from 'mdast-util-from-markdown'
import { gfmStrikethroughFromMarkdown } from 'mdast-util-gfm-strikethrough'
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table'
import { findDeepNesting } from './nesting.ts'
import { MARKDOWN_ELEMENTS, syntaxExtensions, typeOfName } from './syntax.ts'

/** Line and column count from 1. */
export interface MarkupProblem {
  line: number
  column: number
  message: string
}

export interface ElementPosition {
  /** Child indexes from the root of the page. */
  path: number[]
  startLine: number
  endLine: number
}

export type ParseResult =
  | { ok: true; document: PageDocument; positions: ElementPosition[] }
  | { ok: false; problems: MarkupProblem[] }

const MAXIMUM_BLOCK_NESTING = 2 * LIMITS.depth
const MAXIMUM_INLINE_NESTING = 50
const NESTED_TOO_DEEPLY = 'This page has elements nested too deeply.'

export function parseMarkup(source: string, registry: ElementRegistry): ParseResult {
  if (source.length > LIMITS.markupLength) return failure({ line: 1, column: 1, message: TOO_LARGE })
  const lines = source.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split('\n')
  const deepLine = findDeepNesting(lines)
  if (deepLine >= 0) return failure({ line: deepLine + 1, column: 1, message: NESTED_TOO_DEEPLY })
  try {
    return parseLines(lines, registry)
  } catch (error) {
    // The Markdown library is recursive in places. Running out of stack means the text was nested absurdly deep.
    if (error instanceof RangeError) return failure({ line: 1, column: 1, message: NESTED_TOO_DEEPLY })
    throw error
  }
}

function parseLines(lines: string[], registry: ElementRegistry): ParseResult {
  const root = fromMarkdown(lines.join('\n'), {
    extensions: syntaxExtensions(registry),
    mdastExtensions: [directiveFromMarkdown(), gfmTableFromMarkdown(), gfmStrikethroughFromMarkdown(), tableCodeFromMarkdown],
  })
  const converter = new Converter(lines, registry)
  const draft: PageDocument = { version: 1, children: converter.blocks(root.children) }

  const problems = converter.problems
  const validation = validateDocument(draft, registry)
  if (!validation.ok) {
    for (const { path, message } of validation.problems) {
      problems.push({ ...converter.placeOf(draft, path), message })
    }
  }
  if (problems.length > 0) return failure(...problems)

  const { places } = converter
  const document = normalizeDocument(draft, registry, (result, source) => {
    const from = places.get(source)
    if (!from) return
    const known = places.get(result)
    places.set(result, known ? { ...known, endLine: Math.max(known.endLine, from.endLine) } : from)
  })
  return { ok: true, document, positions: positionsOf(document, registry, places) }
}

/**
 * Reads inline code in tables, where a pipe is written as `\|`. The usual rule cannot express code that itself
 * contains a backslash before a pipe, so here each backslash before an escaped pipe is written twice.
 */
const tableCodeFromMarkdown: FromMarkdownExtension = {
  exit: {
    codeText(token) {
      const value = this.resume()
      const node = this.stack.at(-1) as InlineCode
      node.value = this.data.inTable
        ? value.replace(/(\\+)\|/g, (_, backslashes: string) => `${'\\'.repeat((backslashes.length - 1) / 2)}|`)
        : value
      this.exit(token)
    },
  },
}

function failure(...problems: MarkupProblem[]): ParseResult {
  const sorted = problems.toSorted((a, b) => a.line - b.line || a.column - b.column)
  const seen = new Set<string>()
  return {
    ok: false,
    problems: sorted.filter(({ line, message }) => {
      const key = `${line} ${message}`
      return !seen.has(key) && seen.add(key)
    }),
  }
}

interface Place {
  line: number
  column: number
  endLine: number
}

class Converter {
  readonly problems: MarkupProblem[] = []
  readonly places = new Map<PageNode, Place>()
  private readonly lines: string[]
  private readonly registry: ElementRegistry
  /** Fence lengths of the `:::` elements around the current position. */
  private readonly fences: number[] = []
  private blockDepth = 0
  private inlineDepth = 0

  constructor(lines: string[], registry: ElementRegistry) {
    this.lines = lines
    this.registry = registry
  }

  /** Finds the source of the node a path leads to, or of its nearest known ancestor. */
  placeOf(document: PageDocument, path: number[]): { line: number; column: number } {
    let place: Place = { line: 1, column: 1, endLine: 1 }
    let children: PageNode[] | undefined = document.children
    for (const index of path) {
      const node: PageNode | undefined = children?.[index]
      if (!node) break
      place = this.places.get(node) ?? place
      children = 'children' in node ? node.children : undefined
    }
    return { line: place.line, column: place.column }
  }

  blocks(nodes: RootContent[]): ElementNode[] {
    if (this.blockDepth > MAXIMUM_BLOCK_NESTING) {
      if (nodes[0]) this.report(nodes[0], NESTED_TOO_DEEPLY)
      return []
    }
    this.blockDepth++
    const result = nodes.flatMap((node) => this.block(node) ?? [])
    this.blockDepth--
    return result
  }

  private block(node: RootContent): ElementNode | null {
    switch (node.type) {
      case 'paragraph':
        return this.paragraph(node)
      case 'heading':
        if (node.depth === 1) {
          this.report(node, 'Start headings at level 2 (##). The page title is level 1.')
          return null
        }
        return this.element(node, 'heading', { level: node.depth }, this.inline(node.children))
      case 'list': {
        const settings: Settings = node.ordered ? { ordered: true, start: node.start ?? 1 } : {}
        const items = node.children.map((item) => this.element(item, 'listItem', {}, this.blocks(item.children)))
        return this.element(node, 'list', settings, items)
      }
      case 'blockquote':
        return this.element(node, 'quote', {}, this.blocks(node.children))
      case 'code': {
        this.checkCodeClosed(node)
        const language = [node.lang, node.meta].filter(Boolean).join(' ')
        return this.element(node, 'code', language ? { language } : {}, node.value ? [{ type: 'text', text: node.value }] : [])
      }
      case 'thematicBreak':
        return this.element(node, 'divider')
      case 'table': {
        this.checkStrayMarkers(node)
        const rows = node.children.map((row) => {
          const cells = row.children.map((cell, column) => {
            const align = node.align?.[column]
            return this.element(cell, 'tableCell', align ? { align } : {}, this.inline(cell.children))
          })
          return this.element(row, 'tableRow', {}, cells)
        })
        return this.element(node, 'table', {}, rows)
      }
      case 'containerDirective':
        this.checkClosed(node)
        return this.directive(node)
      case 'leafDirective':
        return this.directive(node)
      case 'html':
        this.reportHtml(node)
        return null
      default:
        throw new Error(`Unexpected Markdown node "${node.type}".`)
    }
  }

  private paragraph(node: Paragraph): ElementNode {
    const only = node.children.length === 1 ? node.children[0] : undefined
    if (only?.type === 'image') {
      const settings: Settings = { file: only.url }
      if (only.alt) settings.alt = only.alt
      if (only.title) settings.caption = only.title
      return this.element(node, 'image', settings)
    }
    this.checkStrayMarkers(node)
    return this.element(node, 'paragraph', {}, this.inline(node.children))
  }

  private directive(node: ContainerDirective | LeafDirective): ElementNode | null {
    const type = typeOfName(node.name, this.registry)
    if (MARKDOWN_ELEMENTS.has(node.name)) {
      this.report(node, `Write "${node.name}" with Markdown. It has no ::: form.`)
      return null
    }
    const declaration = this.registry.get(type)
    const settings = Object.entries(node.attributes ?? {}).map(([name, value]) => [name, readSetting(declaration, name, value ?? '')])
    const hasLabel = node.type === 'leafDirective'
      ? node.children.length > 0
      : node.children[0]?.type === 'paragraph' && node.children[0].data?.directiveLabel === true
    if (hasLabel) {
      this.report(node, 'Square brackets are not used here. Write settings such as title="..." inside { }.')
      return null
    }
    let children: ElementNode[] = []
    if (node.type === 'containerDirective') {
      this.fences.push(this.fenceLength(node))
      children = this.blocks(node.children)
      this.fences.pop()
    }
    return this.element(node, type, Object.fromEntries(settings), children)
  }

  private inline(nodes: PhrasingContent[], marks: Mark[] = []): PageNode[] {
    if (this.inlineDepth > MAXIMUM_INLINE_NESTING) {
      if (nodes[0]) this.report(nodes[0], NESTED_TOO_DEEPLY)
      return []
    }
    this.inlineDepth++
    const result = nodes.flatMap((node) => this.inlineNode(node, marks))
    this.inlineDepth--
    return result
  }

  private inlineNode(node: PhrasingContent, marks: Mark[]): PageNode[] {
    switch (node.type) {
      case 'text':
        return [this.text(node, node.value, marks)]
      case 'inlineCode':
        return [this.text(node, node.value, addMark(marks, { type: 'code' }))]
      case 'strong':
        return this.inline(node.children, addMark(marks, { type: 'bold' }))
      case 'emphasis':
        return this.inline(node.children, addMark(marks, { type: 'italic' }))
      case 'delete':
        return this.inline(node.children, addMark(marks, { type: 'strike' }))
      case 'link':
        if (node.title) this.report(node, 'Links cannot have a title. Remove the text in quotes.')
        return this.inline(node.children, addMark(marks, { type: 'link', href: node.url }))
      case 'break':
        return [this.element(node, 'break')]
      case 'textDirective':
        return [this.element(node, node.name, {}, this.inline(node.children))]
      case 'image':
        this.report(node, 'Images need their own line.')
        return []
      case 'html':
        this.reportHtml(node)
        return []
      default:
        throw new Error(`Unexpected Markdown node "${node.type}".`)
    }
  }

  private text(source: Nodes, value: string, marks: Mark[]): PageNode {
    const node: PageNode = marks.length > 0 ? { type: 'text', text: value, marks } : { type: 'text', text: value }
    this.places.set(node, placeOfNode(source))
    return node
  }

  private element(source: Nodes, type: string, settings: Settings = {}, children: PageNode[] = []): ElementNode {
    const node: ElementNode = { type, settings, children }
    this.places.set(node, placeOfNode(source))
    return node
  }

  private fenceLength(node: ContainerDirective): number {
    const { line, column } = node.position!.start
    return /^:*/.exec(this.lines[line - 1]!.slice(column - 1))![0].length
  }

  private checkClosed(node: ContainerDirective): void {
    const { start, end } = node.position!
    const length = this.fenceLength(node)
    const lastLine = this.lines[end.line - 1]!.slice(0, end.column - 1)
    if (end.line > start.line && new RegExp(`^[ \\t>]*:{${length},}[ \\t]*$`).test(lastLine)) return
    const outer = this.fences.at(-1)
    this.report(node, outer !== undefined && outer <= length
      ? `This ${node.name} is inside another element. Start and end the outer element with more colons (${':'.repeat(length + 1)}).`
      : `This ${node.name} is never closed. Add ${':'.repeat(length)} on its own line where it should end.`)
  }

  private checkCodeClosed(node: Code): void {
    const { start, end } = node.position!
    const fence = /^(`+|~+)/.exec(this.lines[start.line - 1]!.slice(start.column - 1))![0]
    const lastLine = this.lines[end.line - 1]!.slice(0, end.column - 1)
    if (end.line > start.line && new RegExp(`^[ \\t>]*${fence[0]}{${fence.length},}[ \\t]*$`).test(lastLine)) return
    this.report(node, `This code is never closed. Add ${fence} on its own line where it should end.`)
  }

  /** Finds lines that look like element markers but ended up as ordinary text. */
  private checkStrayMarkers(node: Paragraph | Table): void {
    const { start, end } = node.position!
    for (let line = start.line; line <= end.line; line++) {
      const full = this.lines[line - 1]!
      const content = line === start.line ? full.slice(start.column - 1) : full
      const match = /^[ \t>]*(?:(:{3,})[ \t]*$|::+([A-Za-z][\w-]*)[ \t]*(?:[[{].*)?$)/.exec(content)
      if (!match) continue
      const column = full.indexOf('::') + 1
      const message = match[1]
        ? `This ${match[1]} does not close anything.`
        : `This ${match[2]} cannot be read. Check the settings inside { }, and leave no space before them.`
      this.problems.push({ line, column, message })
    }
  }

  private reportHtml(node: Nodes): void {
    this.report(node, 'HTML is not supported here. Use an element instead.')
  }

  private report(node: Nodes, message: string): void {
    const { line, column } = placeOfNode(node)
    this.problems.push({ line, column, message })
  }
}

function placeOfNode(node: Nodes): Place {
  const { start, end } = node.position!
  return { line: start.line, column: start.column, endLine: end.line }
}

function addMark(marks: Mark[], mark: Mark): Mark[] {
  return marks.some(({ type }) => type === mark.type) ? marks : [...marks, mark]
}

/** Turns an attribute into the kind of value its setting expects. Anything else is left for validation to refuse. */
function readSetting(element: ElementDeclaration | undefined, name: string, value: string): SettingValue {
  const kind = element && Object.hasOwn(element.settings, name) ? element.settings[name]!.kind : undefined
  if (kind === 'number' && /^\d{1,9}$/.test(value)) return Number(value)
  if (kind === 'toggle' && (value === '' || value === 'true')) return true
  if (kind === 'toggle' && value === 'false') return false
  return value
}

function positionsOf(document: PageDocument, registry: ElementRegistry, places: Map<PageNode, Place>): ElementPosition[] {
  const positions: ElementPosition[] = []
  const visit = (nodes: PageNode[], parent: number[]): void => {
    nodes.forEach((node, index) => {
      if (node.type === 'text' || registry.get(node.type)?.placement === 'inline') return
      const path = [...parent, index]
      const place = places.get(node)
      if (place) positions.push({ path, startLine: place.line, endLine: place.endLine })
      if ('children' in node && node.children) visit(node.children, path)
    })
  }
  visit(document.children, [])
  return positions
}
