import { ownName } from './own.ts'
import {
  isText,
  type ElementNode, type ElementRegistry, type Mark, type PageDocument, type PageNode, type Settings, type TextNode,
} from './types.ts'

const MARK_ORDER = ['link', 'bold', 'italic', 'strike', 'code']

/** Called whenever a new element is made from an existing one. Joined elements are reported once per source. */
export type NormalizeTrace = (result: ElementNode, source: ElementNode) => void

/**
 * Returns the one canonical form of a valid page. Two pages that look the same have the same canonical form,
 * which is what makes converting to text and back exact.
 */
export function normalizeDocument(
  document: PageDocument, registry: ElementRegistry, trace: NormalizeTrace = () => {},
): PageDocument {
  const normalizer = new Normalizer(registry, trace)
  return { version: 1, children: normalizer.children(document.children, false) as ElementNode[] }
}

class Normalizer {
  private readonly registry: ElementRegistry
  private readonly trace: NormalizeTrace

  constructor(registry: ElementRegistry, trace: NormalizeTrace) {
    this.registry = registry
    this.trace = trace
  }

  private element(node: ElementNode): ElementNode {
    const plain = this.registry.get(node.type)?.content === 'plain'
    let children = this.children(node.children ?? [], plain)
    if (node.type === 'table') children = this.alignTable(children as ElementNode[])
    const result = makeElement(node.type, normalizeSettings(node, this.registry), children)
    this.trace(result, node)
    return result
  }

  children(nodes: PageNode[], plain: boolean): PageNode[] {
    const result: PageNode[] = []
    for (const original of nodes) {
      const node = isText(original) ? normalizeText(original, plain) : this.element(original)
      if (isEmpty(node)) continue
      const previous = result.at(-1)
      const joined = previous && this.join(previous, node)
      if (joined) result[result.length - 1] = joined
      else result.push(node)
    }
    while (result[0]?.type === 'break') result.shift()
    while (result.at(-1)?.type === 'break') result.pop()
    return result
  }

  private join(first: PageNode, second: PageNode): PageNode | null {
    if (isText(first) && isText(second)) {
      return sameMarks(first.marks, second.marks) ? { ...first, text: first.text + second.text } : null
    }
    if (isText(first) || isText(second) || first.type !== 'list' || second.type !== 'list') return null
    if (Boolean(first.settings?.ordered) !== Boolean(second.settings?.ordered)) return null
    const result = { ...first, children: [...(first.children ?? []), ...(second.children ?? [])] }
    this.trace(result, first)
    this.trace(result, second)
    return result
  }

  private alignTable(rows: ElementNode[]): ElementNode[] {
    const width = rows.reduce((most, row) => Math.max(most, row.children?.length ?? 0), 0)
    const header = (rows[0]?.children ?? []) as ElementNode[]
    return rows.map((row) => {
      const cells = Array.from({ length: width }, (_, column) => {
        const align = header[column]?.settings?.align
        const source = row.children?.[column] as ElementNode | undefined
        const cell = makeElement('tableCell', align === undefined ? {} : { align }, source?.children ?? [])
        if (source) this.trace(cell, source)
        return cell
      })
      const result = makeElement(row.type, {}, cells)
      this.trace(result, row)
      return result
    })
  }
}

function makeElement(type: string, settings: Settings, children: PageNode[]): ElementNode {
  const element: ElementNode = { type }
  if (Object.keys(settings).length > 0) element.settings = settings
  if (children.length > 0) element.children = children
  return element
}

function normalizeSettings(node: ElementNode, registry: ElementRegistry): Settings {
  const settings: Settings = {}
  if (ownName(node.type) !== null) {
    // The order of the fields is the only one that means something. What is not a field stays as well.
    const fields = registry.get(node.type)?.own?.fields.map(({ name }) => name) ?? []
    const given = node.settings ?? {}
    for (const name of [...fields, ...Object.keys(given).filter((name) => !fields.includes(name)).sort()]) if (Object.hasOwn(given, name)) settings[name] = given[name]!
    return settings
  }
  for (const [name, declaration] of Object.entries(registry.get(node.type)?.settings ?? {})) {
    const value = node.settings?.[name]
    if (value !== undefined && value !== declaration.default) settings[name] = value
  }
  if (node.type === 'list' && !settings.ordered) delete settings.start
  return settings
}

function normalizeText(node: TextNode, plain: boolean): TextNode {
  const text = plain ? node.text : node.text.replace(/[\n\t]/g, ' ')
  if (!node.marks?.length) return { type: 'text', text }
  const marks = node.marks.toSorted((a, b) => MARK_ORDER.indexOf(a.type) - MARK_ORDER.indexOf(b.type))
  return { type: 'text', text, marks }
}

function isEmpty(node: PageNode): boolean {
  if (isText(node)) return node.text === ''
  return ['paragraph', 'heading', 'footnote'].includes(node.type) && !node.children
}

function sameMarks(first: Mark[] = [], second: Mark[] = []): boolean {
  return first.length === second.length && first.every((mark, index) => {
    const other = second[index]!
    return mark.type === other.type && (mark.type !== 'link' || mark.href === (other as typeof mark).href)
  })
}
