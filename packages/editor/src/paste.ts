import {
  checkHref, checkSetting, type ElementDeclaration, type ElementNode, hasForbiddenCharacters, isFieldName, isText, LIMITS, type Mark, OWN_LIMITS, ownName, type PageNode, removeForbiddenCharacters, type Settings, type TextNode,
} from '@wikistead/document'
import { serializeMarkup } from '@wikistead/markup'
import { Fragment, type Node, type ResolvedPos, type Schema, Slice } from 'prosemirror-model'
import { type Command, NodeSelection, Selection, type Transaction } from 'prosemirror-state'
import { tooDeep } from './commands.ts'
import { fromEditor, toNode } from './convert.ts'
import { markType, registryOf, settingsIn, typeOf } from './schema.ts'
import { withoutCells } from './tables.ts'

/** Tags that stand for an element in what is copied, so that other programs understand it as well. */
const TAGS: Record<string, string> = {
  paragraph: 'p', listItem: 'li', quote: 'blockquote', code: 'pre', divider: 'hr', footnote: 'span', break: 'br', image: 'figure', table: 'table', tableRow: 'tr', tableCell: 'td',
}
const MARKS = { bold: 'strong', italic: 'em', strike: 's', code: 'code' } as const
const SIGNS: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
const escape = (text: string) => text.replace(/[&<>"]/g, (sign) => SIGNS[sign]!)

/** Turns what someone copies into HTML that keeps every setting, and into markup for places that only take text. */
export function writeClipboard(whole: Slice, origin = ''): { html: string; text: string } {
  const slice = trim(whole)
  const write = (node: Node): string => {
    if (node.isText) {
      return node.marks.reduceRight((content, mark) => {
        const type = markType(mark.type.name)
        if (type !== 'link') return `<${MARKS[type]}>${content}</${MARKS[type]}>`
        const href = String(mark.attrs.href)
        return `<a href="${escape(href.startsWith('/') ? origin + href : href)}">${content}</a>`
      }, escape(node.text!))
    }
    const name = typeOf(node)
    const settings = settingsIn(node)
    const tag = name === 'heading' ? `h${settings.level ?? 2}` : name === 'list' ? (settings.ordered ? 'ol' : 'ul') : TAGS[name] ?? 'div'
    const open = `<${tag} data-ws="${escape(name)}"${Object.keys(settings).length > 0 ? ` data-ws-settings="${escape(JSON.stringify(settings))}"` : ''}>`
    // Browsers drop the first line break in <pre>.
    if (tag === 'pre') return `${open}\n${node.children.map(write).join('')}</pre>`
    return ['hr', 'br'].includes(tag) ? open : `${open}${node.children.map(write).join('')}</${tag}>`
  }
  const html = `<div data-ws-slice="${slice.openStart} ${slice.openEnd}">${slice.content.content.map(write).join('')}</div>`
  return { html, text: textOf(slice) }
}

function textOf({ content }: Slice): string {
  const { firstChild } = content
  if (!firstChild) return ''
  const { schema } = firstChild.type
  if (firstChild.isInline) {
    // A few words are wanted as they are. Only formatting needs signs.
    if (content.content.every((node) => node.isText && node.marks.length === 0)) return content.textBetween(0, content.size)
    content = Fragment.from(schema.nodes.paragraph!.create(null, content))
  }
  return serializeMarkup(fromEditor(schema.nodes.doc!.create(null, wrapParts(content))).document, registryOf(schema)).trimEnd()
}

/** Leaves out the elements around a selection within them, so that copying from a box does not copy the box. */
function trim(slice: Slice): Slice {
  let { content, openStart, openEnd } = slice
  while (content.childCount === 1 && openStart > 0 && openEnd > 0) {
    // Several cells are a table. A single one is only text.
    if (content.firstChild!.type.name === 'table' && (content.firstChild!.childCount > 1 || content.firstChild!.firstChild!.childCount > 1)) break
    content = content.firstChild!.content
    openStart--
    openEnd--
  }
  // Rows and columns stay whole. So do the others that need a parent of their own kind.
  if (content.firstChild && !content.firstChild.isInline && !content.firstChild.isTextblock && content.firstChild.type.spec.isolating) openStart = 0
  if (content.lastChild && !content.lastChild.isInline && !content.lastChild.isTextblock && content.lastChild.type.spec.isolating) openEnd = 0
  // Browsers drop rows and cells that stand outside of a table.
  if (['tableRow', 'tableCell'].includes(content.firstChild?.type.name ?? '')) return new Slice(wrapParts(content), 0, 0)
  return new Slice(content, openStart, openEnd)
}

/** The element a part belongs into, such as tabs for a tab. */
function parentOf(schema: Schema, part: string): ElementDeclaration | undefined {
  return registryOf(schema).all().find(({ content }) => typeof content === 'object' && content.only.includes(part))
}
const isPart = (node: Node) => registryOf(node.type.schema).get(typeOf(node))?.placement === 'child'

/** Puts parts into an element that can hold them. */
function wrapParts(content: Fragment): Fragment {
  const result: Node[] = []
  let parts: Node[] = []
  const finish = () => {
    if (parts.length === 0) return
    const parent = parentOf(parts[0]!.type.schema, parts[0]!.type.name)!
    result.push(...wrapParts(Fragment.from(parts[0]!.type.schema.nodes[parent.type]!.create({ settings: {} }, parts))).content)
    parts = []
  }
  content.forEach((node) => {
    if (!isPart(node)) {
      finish()
      result.push(node)
    } else {
      if (parts[0] && parts[0].type !== node.type) finish()
      parts.push(node)
    }
  })
  finish()
  return Fragment.from(result)
}

export interface Read {
  slice: Slice
  /** How many images are from elsewhere and were left out. */
  images: number
  /** Names of elements that only another wiki has. What was in them is kept. */
  missing: string[]
}

/**
 * Turns HTML from the clipboard into content for the page. Nothing in it is trusted: elements and settings have to be
 * declared, and everything else counts as text. Links to `origin` become links within the wiki.
 */
export function readClipboard(html: string, schema: Schema, origin = ''): Read {
  // Documents made this way run no scripts and load nothing.
  const { body } = new DOMParser().parseFromString(html, 'text/html')
  const reader = new Reader(schema, origin)
  const own = body.querySelector('[data-ws-slice]')
  const nodes = own && own.parentElement === body ? reader.own(own) : reader.blocks(body)
  const content = Fragment.from(nodes.map((node) => toNode(node, schema)))
  if (own && own.parentElement === body) {
    const [start = 0, end = 0] = own.getAttribute('data-ws-slice')!.split(' ').map(Number)
    return { slice: opened(content, start, end), images: reader.images, missing: [...reader.missing] }
  }
  // The first and the last paragraph join the text around them.
  const only = content.childCount === 1
  const start = content.firstChild?.type.name === 'paragraph' ? 1 : 0
  return { slice: new Slice(content, start, content.lastChild?.type.name === 'paragraph' && (only || start > 0) ? 1 : 0), images: reader.images, missing: [...reader.missing] }
}

/** Opens both sides as far as asked, but never further than there is something to open. */
function opened(content: Fragment, start: number, end: number): Slice {
  const deepest = (wanted: number, next: (fragment: Fragment) => Node | null) => {
    let depth = 0
    for (let node = next(content); node && !node.isLeaf && !node.isInline && depth < wanted; node = next(node.content)) depth++
    return depth
  }
  return new Slice(content, deepest(start, ({ firstChild }) => firstChild), deepest(end, ({ lastChild }) => lastChild))
}

const IGNORED = 'script, style, head, title, meta, link, template, noscript, object, embed, iframe, svg, math, input, select, textarea, audio, video, canvas, map, .ws-hidden, sup.ws-note, .ws-missing-file'
const BLOCKS = new Set([
  'address', 'article', 'aside', 'body', 'caption', 'center', 'dd', 'details', 'dialog', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'header', 'legend', 'main',
  'nav', 'p', 'search', 'section', 'summary',
])
/** Browsers and programs cannot nest without end, but someone could write such HTML. */
const DEEPEST = 200
const IMAGE = /^\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/(?:page\/)?([^/]+)$/

class Reader {
  images = 0
  readonly missing = new Set<string>()
  private readonly schema: Schema
  private readonly origin: string
  private depth = 0

  constructor(schema: Schema, origin: string) {
    this.schema = schema
    this.origin = origin
  }

  /** The content of something copied from this editor. It can also be words without a paragraph, or parts such as a tab. */
  own(parent: Element): PageNode[] {
    const elements = [...parent.children].filter((child) => child.hasAttribute('data-ws'))
    const placements = elements.map((child) => this.declaration(child)?.placement)
    if (elements.length === 0 || placements.every((placement) => placement === 'inline')) return this.inline(parent, true)
    if (placements.every((placement) => placement === 'child')) return elements.flatMap((child) => this.element(child) ?? [])
    return this.blocks(parent, true)
  }

  blocks(parent: ParentNode, exact = false): ElementNode[] {
    const flow = new Flow()
    if (this.depth < DEEPEST) {
      this.depth++
      this.walk(parent, flow, [], exact)
      this.depth--
    } else flow.text(parent.textContent ?? '', [], exact)
    flow.finish()
    return wordLists(flow.blocks)
  }

  private walk(parent: ParentNode, flow: Flow, marks: Mark[], exact: boolean): void {
    if (this.depth > DEEPEST) return flow.text(parent.textContent ?? '', marks, exact)
    this.depth++
    for (const child of parent.childNodes) {
      if (child.nodeType === 3) flow.text(child.nodeValue!, marks, exact)
      else if (child.nodeType === 1) this.child(child as Element, flow, marks, exact)
    }
    this.depth--
  }

  private child(element: Element, flow: Flow, marks: Mark[], exact: boolean): void {
    if (element.matches(IGNORED)) return
    const own = this.declaration(element)
    if (own) {
      const node = this.element(element)
      if (own.placement === 'inline' && node) flow.inline(node)
      else if (own.placement === 'block' && node) flow.block(node)
      else {
        flow.finish()
        // A part in the wrong place, or something without a setting it needs.
        for (const block of this.blocks(element, true)) flow.block(block)
      }
      return
    }
    const tag = element.localName
    const heading = /^h([1-6])$/.exec(tag)
    if (heading) return flow.block({ type: 'heading', ...settings({ level: Math.max(2, Number(heading[1])) }, { level: 2 }), children: noBreaks(this.inline(element, exact)) })
    switch (tag) {
      case 'br': return flow.inline({ type: 'break' })
      case 'hr': return flow.block({ type: 'divider' })
      case 'ul':
      case 'ol':
      case 'menu': return flow.block(this.list(element))
      case 'li': return flow.block({ type: 'list', children: [{ type: 'listItem', children: filled(this.blocks(element)) }] })
      case 'blockquote': return flow.block({ type: 'quote', children: filled(this.blocks(element)) })
      case 'pre':
      case 'listing': return flow.block(codeOf(element))
      case 'table': return this.table(element as HTMLTableElement, flow)
      case 'img': return this.image(element, '', flow)
      case 'picture': {
        const image = element.querySelector('img')
        return image ? this.image(image, '', flow) : undefined
      }
    }
    if (tag === 'figure') {
      const images = element.querySelectorAll('img')
      if (images.length === 1) return this.image(images[0]!, line(element.querySelector('figcaption')?.textContent ?? ''), flow)
    }
    const word = wordItem(element)
    if (word) {
      const content = element.cloneNode(true) as Element
      for (const marker of content.querySelectorAll('[style*="mso-list" i]')) marker.remove()
      flow.finish()
      return void flow.blocks.push({ type: WORD_ITEM, settings: word, children: this.inline(content, false) } as unknown as ElementNode)
    }
    if (BLOCKS.has(tag)) {
      flow.finish()
      this.walk(element, flow, marks, exact)
      return flow.finish()
    }
    this.walk(element, flow, this.marksOf(element, marks), exact)
  }

  /** Text and formatting. Anything that is more than that becomes text. */
  private inline(element: ParentNode, exact: boolean): PageNode[] {
    const flow = new Flow()
    this.depth++
    this.walk(element, flow, [], exact)
    this.depth--
    flow.finish()
    return flow.words()
  }

  private marksOf(element: Element, marks: Mark[]): Mark[] {
    const tag = element.localName
    const { style } = element as HTMLElement
    const result = new Map(marks.map((mark) => [mark.type, mark]))
    const set = (type: 'bold' | 'italic' | 'strike' | 'code', on: boolean | null) => {
      if (on) result.set(type, { type })
      else if (on === false) result.delete(type)
    }
    if (['b', 'strong'].includes(tag)) set('bold', true)
    if (['i', 'em', 'cite', 'dfn', 'var'].includes(tag)) set('italic', true)
    if (['s', 'strike', 'del'].includes(tag)) set('strike', true)
    if (['code', 'kbd', 'samp', 'tt'].includes(tag)) set('code', true)
    // Google Docs puts everything into a <b> that is not bold.
    const weight = style?.fontWeight
    if (weight) set('bold', weight === 'bold' || weight === 'bolder' || Number(weight) >= 600)
    if (style?.fontStyle) set('italic', /italic|oblique/.test(style.fontStyle))
    if (/line-through/.test(`${style?.textDecoration} ${style?.textDecorationLine}`)) set('strike', true)
    if (tag === 'a') {
      const href = this.href(element.getAttribute('href') ?? '')
      if (href) result.set('link', { type: 'link', href })
    }
    return [...result.values()]
  }

  private href(address: string): string | null {
    let href = address.trim()
    if (this.origin && (href === this.origin || href.startsWith(`${this.origin}/`))) href = href.slice(this.origin.length) || '/'
    return checkHref(href) === null ? href : null
  }

  private list(element: Element): ElementNode {
    const items: ElementNode[] = []
    for (const child of element.children) {
      if (child.matches(IGNORED)) continue
      if (child.localName === 'li') items.push({ type: 'listItem', children: filled(this.blocks(child)) })
      else {
        // Some programs put an inner list beside the item it belongs to.
        const blocks = this.blocks({ childNodes: [child], textContent: child.textContent } as unknown as ParentNode)
        if (items.length > 0) items.at(-1)!.children!.push(...blocks)
        else if (blocks.length > 0) items.push({ type: 'listItem', children: blocks })
      }
    }
    const start = Number(element.getAttribute('start') ?? 1)
    const ordered = element.localName === 'ol'
    return {
      type: 'list', ...settings({ ordered, start: ordered && Number.isInteger(start) && start >= 0 && start <= 999_999 ? start : 1 }, { ordered: false, start: 1 }),
      children: items.length > 0 ? items : [{ type: 'listItem', children: [{ type: 'paragraph' }] }],
    }
  }

  /** Cells that reach over several places are split. The text stays in the first. */
  private table(element: HTMLTableElement, flow: Flow): void {
    const { caption } = element
    if (caption) for (const block of this.blocks(caption)) flow.block(block)
    const rows: (PageNode[] | undefined)[][] = []
    const places = LIMITS.nodes / 10
    let taken = 0
    for (const [index, row] of [...element.rows].entries()) {
      rows[index] ??= []
      let column = 0
      for (const cell of row.cells) {
        while (rows[index][column]) column++
        const content = this.cell(cell)
        const wide = Math.min(cell.colSpan || 1, 100)
        const high = Math.min(cell.rowSpan || 1, element.rows.length - index)
        for (let y = 0; y < high; y++) {
          for (let x = 0; x < wide && taken < places; x++, taken++) (rows[index + y] ??= [])[column + x] = x === 0 && y === 0 ? content : []
        }
        column += wide
      }
    }
    const width = Math.max(0, ...rows.map((row) => row.length))
    if (width === 0) return
    flow.block({
      type: 'table', children: rows.filter((row) => row.length > 0).map((row) => ({
        type: 'tableRow', children: Array.from({ length: width }, (_, column) => ({ type: 'tableCell', children: row[column] ?? [] })),
      })),
    })
  }

  private cell(cell: Element): PageNode[] {
    return joined(this.blocks(cell))
  }

  private image(element: Element, caption: string, flow: Flow): void {
    const source = element.getAttribute('src') ?? ''
    const file = URL.canParse(source) ? IMAGE.exec(new URL(source).pathname)?.[1] : undefined
    let name = ''
    try {
      name = file ? decodeURIComponent(file) : ''
    } catch {
      // Not an address this wiki makes.
    }
    const declared = registryOf(this.schema).get('image')!.settings
    if (!name || checkSetting(declared.file!, name) !== null) {
      this.images++
      return
    }
    const values: Settings = { file: name, alt: line(element.getAttribute('alt') ?? ''), caption }
    flow.block({ type: 'image', settings: this.checked(values, declared) })
  }

  private declaration(element: Element): ElementDeclaration | undefined {
    const name = element.getAttribute('data-ws')
    const found = name ? registryOf(this.schema).get(name) : undefined
    const own = name && !found ? ownName(name) : null
    if (own !== null) this.missing.add(own)
    return found
  }

  private checked(values: unknown, declared: ElementDeclaration['settings'], own = false): Settings {
    const result: Settings = {}
    if (typeof values !== 'object' || values === null) return result
    if (own) {
      const fits = ([name, value]: [string, unknown]) => isFieldName(name) && typeof value === 'string' && value.length <= OWN_LIMITS.valueLength && !hasForbiddenCharacters(value)
      return Object.fromEntries(Object.entries(values).filter(fits).slice(0, OWN_LIMITS.values)) as Settings
    }
    for (const [name, value] of Object.entries(values)) {
      if (Object.hasOwn(declared, name) && value !== declared[name]!.default && checkSetting(declared[name]!, value) === null) result[name] = value
    }
    return result
  }

  /** An element that was copied from this editor. Null if it lacks something it cannot be without. */
  private element(element: Element): ElementNode | null {
    const { type, content, settings: declared } = this.declaration(element)!
    let values: unknown
    try {
      values = JSON.parse(element.getAttribute('data-ws-settings') ?? '{}')
    } catch {
      values = {}
    }
    const node: ElementNode = { type, settings: this.checked(values, declared, ownName(type) !== null) }
    for (const [name, declaration] of Object.entries(declared)) if ('required' in declaration && declaration.required && !node.settings![name]) return null
    if (content === 'none') return node
    if (this.depth > DEEPEST) return null
    this.depth++
    if (content === 'plain') {
      const text = removeForbiddenCharacters(element.textContent ?? '')
      node.children = text ? [{ type: 'text', text }] : []
    } else if (content === 'inline') {
      const words = this.inline(element, true).filter((word) => word.type !== type)
      const breaks = registryOf(this.schema).get(type)!.allowsBreaks !== false
      node.children = breaks ? words : noBreaks(words)
    } else if (content === 'blocks') node.children = ownName(type) !== null && element.childNodes.length === 0 ? [] : filled(this.blocks(element, true))
    else {
      // Browsers add a <tbody>.
      const parts = [...element.children].flatMap((child) => (child.localName === 'tbody' ? [...child.children] : child))
      node.children = parts.filter((child) => content.only.includes(child.getAttribute('data-ws') ?? '')).flatMap((child) => this.element(child) ?? [])
      if (node.children.length === 0) {
        this.depth--
        return null
      }
    }
    this.depth--
    return node
  }
}

/** Collects blocks. Words without a paragraph of their own get one. */
class Flow {
  readonly blocks: ElementNode[] = []
  private line: PageNode[] = []
  /** The part after the last words, in which spaces are joined. */
  private space = true

  text(text: string, marks: Mark[], exact: boolean): void {
    let clean = removeForbiddenCharacters(exact ? text : text.replace(/[ \t\r\n\f]+/g, ' '))
    if (!exact && this.space) clean = clean.replace(/^ /, '')
    if (clean === '') return
    this.space = !exact && clean.endsWith(' ')
    const last = this.line.at(-1)
    if (last && isText(last) && JSON.stringify(last.marks ?? []) === JSON.stringify(marks)) last.text += clean
    else this.line.push({ type: 'text', text: clean, ...(marks.length > 0 ? { marks } : {}) } as TextNode)
    if (exact) this.exact = true
  }
  private exact = false

  inline(node: ElementNode): void {
    this.line.push(node)
    this.space = node.type === 'break'
    if (node.type !== 'break') this.exact = true
  }

  block(node: ElementNode): void {
    this.finish()
    this.blocks.push(node)
  }

  finish(): void {
    if (!this.exact) {
      while (this.line.at(-1)?.type === 'break') this.line.pop()
      const last = this.line.at(-1)
      if (last && isText(last)) last.text = last.text.replace(/ $/, '')
    }
    const blank = this.line.every((node) => isText(node) && node.text.replaceAll('\u00a0', ' ').trim() === '')
    if (!blank || (this.exact && this.line.length > 0)) this.blocks.push({ type: 'paragraph', children: this.line.filter((node) => !isText(node) || node.text !== '') })
    this.line = []
    this.space = true
    this.exact = false
  }

  /** Everything as one line of text. */
  words(): PageNode[] {
    return joined(this.blocks)
  }
}

/** Turns blocks into words. A space stands where one ended. */
function joined(blocks: PageNode[]): PageNode[] {
  const result: PageNode[] = []
  const add = (nodes: PageNode[]) => {
    for (const node of nodes) {
      if (isText(node) || node.type === 'break' || node.type === 'footnote') result.push(node)
      else {
        if (result.length > 0) result.push({ type: 'text', text: ' ' })
        add(node.children ?? [])
      }
    }
  }
  if (blocks.length === 1 && blocks[0]!.type === 'paragraph') return (blocks[0] as ElementNode).children ?? []
  add(blocks)
  return result
}

const noBreaks = (nodes: PageNode[]): PageNode[] => nodes.map((node) => (node.type === 'break' ? { type: 'text', text: ' ' } : node))
const filled = (blocks: ElementNode[]): ElementNode[] => (blocks.length > 0 ? blocks : [{ type: 'paragraph' }])
const line = (text: string) => removeForbiddenCharacters(text.replace(/\s+/g, ' ')).trim().slice(0, 500)

function settings(values: Settings, defaults: Settings): { settings?: Settings } {
  const set = Object.fromEntries(Object.entries(values).filter(([name, value]) => value !== defaults[name]))
  return Object.keys(set).length > 0 ? { settings: set } : {}
}

function codeOf(element: Element): ElementNode {
  const copy = element.cloneNode(true) as Element
  for (const end of copy.querySelectorAll('br')) end.replaceWith('\n')
  const text = removeForbiddenCharacters((copy.textContent ?? '').replace(/\r\n?/g, '\n')).replace(/\n$/, '')
  return { type: 'code', children: text ? [{ type: 'text', text }] : [] }
}

/** Word writes lists as paragraphs with a marker in the text and the level in a style. */
const WORD_ITEM = 'wordItem'
function wordItem(element: Element): { level: number; ordered: boolean } | null {
  if (element.localName !== 'p' && element.localName !== 'div') return null
  const level = /mso-list:[^;"]*?level(\d)/i.exec(element.getAttribute('style') ?? '')
  if (!level) return null
  const marker = element.querySelector('[style*="mso-list" i]')?.textContent ?? ''
  return { level: Number(level[1]), ordered: /^\s*[\p{L}\p{N}]{1,5}[.)]/u.test(marker) }
}

function wordLists(blocks: ElementNode[]): ElementNode[] {
  if (!blocks.some(({ type }) => type === WORD_ITEM)) return blocks
  const result: ElementNode[] = []
  /** The lists that are open, by level. */
  let open: { level: number; list: ElementNode }[] = []
  for (const block of blocks) {
    if (block.type !== WORD_ITEM) {
      open = []
      result.push(block)
      continue
    }
    const { level, ordered } = block.settings as { level: number; ordered: boolean }
    while (open.length > 0 && (open.at(-1)!.level > level || (open.at(-1)!.level === level && Boolean(open.at(-1)!.list.settings?.ordered) !== ordered))) open.pop()
    if (open.at(-1)?.level !== level) {
      const list: ElementNode = { type: 'list', ...(ordered ? { settings: { ordered } } : {}), children: [] }
      const around = open.at(-1)?.list.children!.at(-1) as ElementNode | undefined
      if (around) around.children!.push(list)
      else result.push(list)
      open.push({ level, list })
    }
    open.at(-1)!.list.children!.push({ type: 'listItem', children: [{ type: 'paragraph', children: block.children ?? [] }] })
  }
  return result
}

/** Plain text. An empty line starts a new paragraph, except in code, which stays as it is. */
export function readText(text: string, schema: Schema, code = false): Slice {
  if (code) {
    const lines = removeForbiddenCharacters(text.replace(/\r\n?/g, '\n'))
    return lines ? new Slice(Fragment.from(schema.text(lines)), 0, 0) : Slice.empty
  }
  const clean = removeForbiddenCharacters(text.replace(/\r\n?/g, '\n')).replace(/^\n+|\n+$/g, '')
  if (clean === '') return Slice.empty
  const paragraphs = clean.split(/\n[ \t]*\n\s*/).map((part) => schema.nodes.paragraph!.create(null, part.split('\n').flatMap((line, index) => [
    ...(index > 0 ? [schema.nodes.break!.create()] : []), ...(line ? [schema.text(line)] : []),
  ])))
  return new Slice(Fragment.from(paragraphs), 1, 1)
}

export type Refusal = 'large' | 'deep'

/** Puts content from the clipboard in the place of the selection. `refused` is called instead if the page could not hold it. */
export const paste = (slice: Slice, refused: (why: Refusal) => void): Command => (state, dispatch) => {
  if (slice.size === 0) return false
  const tr = withoutCells(state) ?? state.tr
  const { selection } = tr
  if (slice.content.textBetween(0, slice.content.size, ' ').length > LIMITS.textLength || sizeOf(slice.content) > LIMITS.nodes) {
    refused('large')
    return false
  }
  const { $from } = selection
  if ($from.parent.inlineContent && !(selection instanceof NodeSelection && !selection.node.isInline) && !canHoldBlocks($from)) slice = new Slice(wordsOf(slice.content, $from.parent), 0, 0)
  const first = slice.content.firstChild
  if (first && isPart(first) && slice.openStart === 0) {
    // Beside a part of the same kind, or else in an element of its own.
    for (let depth = $from.depth; depth >= 0; depth--) {
      const own = selection instanceof NodeSelection && depth === $from.depth && selection.node.type === first.type
      if (!own && (depth === $from.depth || $from.node(depth + 1).type !== first.type)) continue
      const position = own ? selection.to : $from.after(depth + 1)
      if (!slice.content.content.every((node) => node.type === first.type)) break
      tr.insert(position, slice.content)
      tr.setSelection(NodeSelection.create(tr.doc, position))
      return finish(tr, dispatch, refused)
    }
    slice = new Slice(wrapParts(slice.content), 0, 0)
  } else if (first && isPart(first)) {
    const wrapped = wrapParts(slice.content)
    const deeper = depthTo(wrapped, first.type.name)
    slice = new Slice(wrapped, slice.openStart + deeper, slice.openEnd + deeper)
  }
  if (slice.content.childCount === 1 && slice.openStart === 0 && slice.openEnd === 0) {
    const node = slice.content.firstChild!
    const from = tr.selection.from
    tr.replaceSelectionWith(node, false)
    if (!node.isInline) {
      let found = -1
      tr.doc.nodesBetween(Math.max(0, from - 1), tr.doc.content.size, (other, position) => {
        if (found < 0 && other === node) found = position
        return found < 0
      })
      if (found >= 0 && NodeSelection.isSelectable(node)) tr.setSelection(NodeSelection.create(tr.doc, found))
    }
  } else {
    tr.replaceSelection(slice)
    const end = tr.mapping.map(selection.to)
    if (!(tr.selection instanceof NodeSelection)) tr.setSelection(Selection.near(tr.doc.resolve(Math.min(tr.selection.to || end, tr.doc.content.size)), -1))
  }
  return finish(tr, dispatch, refused)
}

function finish(tr: Transaction, dispatch: ((tr: Transaction) => void) | undefined, refused: (why: Refusal) => void): boolean {
  if (tooDeep(tr)) {
    refused('deep')
    return false
  }
  dispatch?.(tr.scrollIntoView().setMeta('paste', true))
  return true
}

function sizeOf(content: Fragment): number {
  let count = 0
  content.descendants(() => { count++ })
  return count
}

function depthTo(content: Fragment, type: string): number {
  let depth = 0
  for (let node = content.firstChild; node && node.type.name !== type; node = node.firstChild) depth++
  return depth
}

/** Code, table cells and footnotes hold one piece of text. A second paragraph would break them apart. */
const canHoldBlocks = ({ parent, depth }: ResolvedPos) => depth > 0 && !parent.type.spec.code && parent.type.name !== 'tableCell'

/** The words of any content, in the form a parent can hold. */
export function wordsOf(content: Fragment, parent: Node): Fragment {
  const { schema } = parent.type
  if (parent.type.spec.code) return Fragment.from(plain(content) ? schema.text(plain(content)) : null)
  const result: Node[] = []
  content.descendants((node) => {
    if (!node.isInline) {
      if (node.isTextblock && result.length > 0) result.push(schema.text(' '))
      return true
    }
    if (node.isText || parent.type.contentMatch.matchType(node.type)) result.push(node)
    else if (node.type.name === 'break') result.push(schema.text(' '))
    return false
  })
  return Fragment.from(result)
}
const plain = (content: Fragment) => content.textBetween(0, content.size, '\n', (node) => (node.type.name === 'break' ? '\n' : ''))
