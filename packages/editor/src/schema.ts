import { type ElementDeclaration, type ElementRegistry, type Mark, ownName, type Settings } from '@wikistead/document'
import { elementLook } from '@wikistead/render'
import { type DOMOutputSpec, type MarkSpec, type Node, type NodeSpec, type NodeType, Schema } from 'prosemirror-model'

/** The order in which formatting is stored and nested. */
const MARKS = { link: 'a', bold: 'strong', italic: 'em', strike: 's', code: 'code' } as const

/** Marks need names of their own, because code is an element as well as a kind of formatting. */
export const markName = (type: Mark['type']) => `${type}Mark`
export const markType = (name: string) => name.slice(0, -'Mark'.length) as Mark['type']

/** Elements that pasted text or a cursor can be inside of without breaking them apart. */
const ISOLATING = ['column', 'tab', 'tableCell', 'table']

export const settingsIn = (node: Node) => node.attrs.settings as Settings

/** The elements that a wiki made itself share two nodes: one with room for content and one without. */
const OWN = 'own'
const OWN_ALONE = 'ownAlone'
/** The type of an element on the page. */
export const typeOf = (node: Node): string => (isOwn(node) ? String(node.attrs.type) : node.type.name)
export const isOwn = (node: Node): boolean => node.type.name === OWN || node.type.name === OWN_ALONE

/** The node for an element. Content that the element has no place for any more keeps its room. */
export function nodeFor(schema: Schema, type: string, hasContent: boolean): { type: NodeType; attrs: Record<string, unknown> } {
  if (ownName(type) === null) return { type: schema.nodes[type]!, attrs: {} }
  const room = hasContent || registryOf(schema).get(type)?.own?.content === true
  return { type: schema.nodes[room ? OWN : OWN_ALONE]!, attrs: { type } }
}

/** Makes the rules for documents in the visual editor out of the element declarations. */
export function createSchema(registry: ElementRegistry): Schema {
  const elements = registry.all()
  const nodes: Record<string, NodeSpec> = { doc: { content: 'block+' }, text: { group: 'inline' } }
  for (const declaration of elements) nodes[declaration.type] = elementSpec(declaration, elements, registry)
  const own = { group: 'block', draggable: false, attrs: { type: {}, settings: { default: {} } } }
  nodes[OWN] = { ...own, content: 'block+', defining: true, toDOM: () => ['div', { class: 'ws-held' }, 0] }
  nodes[OWN_ALONE] = { ...own, toDOM: () => ['div', { class: 'ws-held' }] }
  const marks: Record<string, MarkSpec> = {}
  for (const [type, tag] of Object.entries(MARKS) as [Mark['type'], string][]) {
    marks[markName(type)] = type === 'link'
      ? { attrs: { href: {} }, inclusive: false, toDOM: (mark) => [tag, { href: mark.attrs.href }, 0] }
      : { toDOM: () => [tag, 0] }
  }
  const schema = new Schema({ nodes, marks })
  schema.cached.registry = registry
  return schema
}

export const registryOf = (schema: Schema) => schema.cached.registry as ElementRegistry

function elementSpec(declaration: ElementDeclaration, all: ElementDeclaration[], registry: ElementRegistry): NodeSpec {
  const { type, placement, content } = declaration
  const inline = placement === 'inline'
  return {
    ...(placement === 'child' ? {} : { group: placement }),
    inline,
    content: contentOf(declaration, all),
    marks: content === 'plain' ? '' : content === 'inline' ? '_' : undefined,
    code: content === 'plain',
    // A footnote appears as its number. Its text is edited elsewhere.
    atom: inline,
    defining: !inline && content !== 'inline' && content !== 'none',
    isolating: ISOLATING.includes(type),
    draggable: false,
    attrs: { settings: { default: {} } },
    toDOM: (node) => elementDom(node, registry),
    ...(type === 'break' ? { leafText: () => '\n' } : {}),
  }
}

/** Containers always have a paragraph, because the cursor needs a place. */
function contentOf(declaration: ElementDeclaration, all: ElementDeclaration[]): string {
  const { content } = declaration
  if (content === 'none') return ''
  if (content === 'blocks') return 'block+'
  if (content === 'plain') return 'text*'
  if (typeof content === 'object') return `(${content.only.join('|')})+`
  const allowed = all.filter(({ placement, type }) => placement === 'inline' && type !== declaration.type && (type !== 'break' || declaration.allowsBreaks !== false))
  return `(${['text', ...allowed.map(({ type }) => type)].join('|')})*`
}

/** Titles are settings, so they cannot be typed into. */
const title = (settings: Settings): DOMOutputSpec[] =>
  (settings.title ? [['p', { class: 'ws-title', contenteditable: 'false' }, String(settings.title)]] : [])

/** The same classes as on the finished page. `style` never reaches the HTML, so the security policy allows it. */
function elementDom(node: Node, registry: ElementRegistry): DOMOutputSpec {
  const type = node.type.name
  const settings = settingsIn(node)
  const look = elementLook({ type, settings }, registry)
  const attributes = {
    class: look.filter((part) => typeof part === 'string').join(' ') || undefined,
    style: look.map((part) => (typeof part === 'string' ? '' : `${part.property}:${part.value};`)).join('') || undefined,
  }
  const body: DOMOutputSpec = ['div', { class: 'ws-body' }, 0]
  switch (type) {
    case 'paragraph': return ['p', 0]
    case 'heading': return [`h${settings.level ?? 2}`, 0]
    case 'list': return settings.ordered ? ['ol', { start: settings.start === undefined ? undefined : String(settings.start) }, 0] : ['ul', 0]
    case 'listItem': return ['li', 0]
    case 'quote': return ['blockquote', 0]
    case 'code': return ['pre', { class: 'ws-code', 'data-language': settings.language || undefined, spellcheck: 'false' }, ['code', 0]]
    case 'divider': return ['hr']
    case 'break': return ['br']
    case 'footnote': return ['span', { class: 'ws-note' }, 0]
    case 'table': return ['div', { class: 'ws-table' }, ['table', ['tbody', 0]]]
    case 'tableRow': return ['tr', 0]
    case 'tableCell': return ['td', { class: settings.align ? `ws-cell-${settings.align}` : undefined }, 0]
    case 'toc': return ['nav', { class: 'ws-toc' }]
    case 'image': return ['figure', attributes]
    case 'tab': return ['section', { class: 'ws-tab' }, ...title(settings), body]
    case 'box': case 'infobox': return ['div', attributes, ...title(settings), body]
    case 'collapsible': return ['details', { ...attributes, open: 'open' }, ['summary', { contenteditable: 'false' }, String(settings.title ?? '')], body]
    default: return ['div', attributes, 0]
  }
}
