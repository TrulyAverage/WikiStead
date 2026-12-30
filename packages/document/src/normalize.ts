import {
  isText,
  type ElementNode, type ElementRegistry, type Mark, type PageDocument, type PageNode, type Settings, type TextNode,
} from './types.ts'

const MARK_ORDER = ['link', 'bold', 'italic', 'strike', 'code']

/**
 * Returns the one canonical form of a valid page. Two pages that look the same have the same canonical form,
 * which is what makes converting to text and back exact.
 */
export function normalizeDocument(document: PageDocument, registry: ElementRegistry): PageDocument {
  return { version: 1, children: normalizeChildren(document.children, registry, false) as ElementNode[] }
}

function normalizeElement(node: ElementNode, registry: ElementRegistry): ElementNode {
  const plain = registry.get(node.type)?.content === 'plain'
  let children = normalizeChildren(node.children ?? [], registry, plain)
  if (node.type === 'table') children = alignTable(children as ElementNode[])
  return makeElement(node.type, normalizeSettings(node, registry), children)
}

function makeElement(type: string, settings: Settings, children: PageNode[]): ElementNode {
  const element: ElementNode = { type }
  if (Object.keys(settings).length > 0) element.settings = settings
  if (children.length > 0) element.children = children
  return element
}

function normalizeSettings(node: ElementNode, registry: ElementRegistry): Settings {
  const settings: Settings = {}
  for (const [name, declaration] of Object.entries(registry.get(node.type)?.settings ?? {})) {
    const value = node.settings?.[name]
    if (value !== undefined && value !== declaration.default) settings[name] = value
  }
  if (node.type === 'list' && !settings.ordered) delete settings.start
  return settings
}

function normalizeChildren(nodes: PageNode[], registry: ElementRegistry, plain: boolean): PageNode[] {
  const result: PageNode[] = []
  for (const original of nodes) {
    const node = isText(original) ? normalizeText(original, plain) : normalizeElement(original, registry)
    if (isEmpty(node)) continue
    const previous = result.at(-1)
    const joined = previous && join(previous, node)
    if (joined) result[result.length - 1] = joined
    else result.push(node)
  }
  while (result[0]?.type === 'break') result.shift()
  while (result.at(-1)?.type === 'break') result.pop()
  return result
}

function normalizeText(node: TextNode, plain: boolean): TextNode {
  const text = plain ? node.text : node.text.replace(/[\n\t]/g, ' ')
  if (!node.marks?.length) return { type: 'text', text }
  const marks = node.marks.toSorted((a, b) => MARK_ORDER.indexOf(a.type) - MARK_ORDER.indexOf(b.type))
  return { type: 'text', text, marks }
}

function isEmpty(node: PageNode): boolean {
  if (isText(node)) return node.text === ''
  return (node.type === 'paragraph' || node.type === 'footnote') && !node.children
}

function join(first: PageNode, second: PageNode): PageNode | null {
  if (isText(first) && isText(second)) {
    return sameMarks(first.marks, second.marks) ? { ...first, text: first.text + second.text } : null
  }
  if (isText(first) || isText(second) || first.type !== 'list' || second.type !== 'list') return null
  if (Boolean(first.settings?.ordered) !== Boolean(second.settings?.ordered)) return null
  return { ...first, children: [...(first.children ?? []), ...(second.children ?? [])] }
}

function sameMarks(first: Mark[] = [], second: Mark[] = []): boolean {
  return first.length === second.length && first.every((mark, index) => {
    const other = second[index]!
    return mark.type === other.type && (mark.type !== 'link' || mark.href === (other as typeof mark).href)
  })
}

function alignTable(rows: ElementNode[]): ElementNode[] {
  const width = Math.max(0, ...rows.map((row) => row.children?.length ?? 0))
  const header = (rows[0]?.children ?? []) as ElementNode[]
  return rows.map((row) => {
    const cells = Array.from({ length: width }, (_, column) => {
      const align = header[column]?.settings?.align
      const cell = row.children?.[column] as ElementNode | undefined
      return makeElement('tableCell', align === undefined ? {} : { align }, cell?.children ?? [])
    })
    return makeElement(row.type, {}, cells)
  })
}
