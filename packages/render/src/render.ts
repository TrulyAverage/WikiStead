import {
  normalizeDocument, ownName, type ElementNode, type ElementRegistry, type Mark, type PageDocument, type PageNode, type Settings, type TextNode,
} from '@wikistead/document'
import { escapeHtml, openTag, tag } from './html.ts'
import { elementLook, settingsOf } from './look.ts'
import { createSlugger, slugify } from './slugs.ts'
import { StyleSheet } from './styles.ts'

export interface RenderOptions {
  registry: ElementRegistry
  /** Receives a decoded address without its section, such as `/guide:first-steps`. */
  pageExists(path: string): boolean
  resolveFile(name: string): { url: string; width: number; height: number } | null
}

export interface RenderedPage {
  html: string
  /** Rules for values such as custom colors. Serve them in a style sheet, never as style attributes. */
  css: string
}

export interface HeadingEntry {
  level: number
  id: string
  text: string
}

const MARK_TAGS = { bold: 'strong', italic: 'em', strike: 's', code: 'code' } as const

/** Renders a valid page. Validate pages before storing them; this function trusts setting values. */
export function renderDocument(document: PageDocument, options: RenderOptions): RenderedPage {
  return new Renderer(options).page(normalizeDocument(document, options.registry).children)
}

class Renderer {
  private readonly options: RenderOptions
  private readonly sheet = new StyleSheet()
  private readonly headings = new Map<ElementNode, HeadingEntry>()
  private readonly notes: string[] = []

  constructor(options: RenderOptions) {
    this.options = options
  }

  page(nodes: ElementNode[]): RenderedPage {
    this.collectHeadings(nodes, createSlugger())
    const body = this.blocks(nodes)
    return { html: body + this.noteList(), css: this.sheet.toString() }
  }

  private collectHeadings(nodes: PageNode[], nextSlug: (text: string) => string): void {
    for (const node of nodes as ElementNode[]) {
      if (node.type === 'heading') {
        const text = plainText(node.children ?? [])
        this.headings.set(node, { level: Number(node.settings?.level ?? 2), id: `s-${nextSlug(text)}`, text })
      } else if (node.children) {
        this.collectHeadings(node.children, nextSlug)
      }
    }
  }

  private blocks(nodes: PageNode[] = []): string {
    return nodes.map((node) => this.block(node as ElementNode)).join('')
  }

  private block(node: ElementNode): string {
    const settings = settingsOf(node, this.options.registry)
    const children = node.children ?? []
    const own = ownName(node.type)
    // The outer box limits the CSS of the element, which can change the inner one.
    if (own !== null) {
      const names = [own, ...String(node.settings?.former ?? '').split(' ').filter(Boolean)]
      return tag('div', { class: `ws-in-${own}` }, tag('div', { class: ['ws-own', ...names.map((name) => `ws-own-${name}`)].join(' ') }, this.blocks(children)))
    }
    switch (node.type) {
      case 'paragraph':
        return tag('p', {}, this.inline(children))
      case 'heading': {
        const { level, id } = this.headings.get(node)!
        return tag(`h${level}`, { id }, this.inline(children))
      }
      case 'list': {
        const items = children.map((item) => tag('li', {}, this.blocks((item as ElementNode).children))).join('')
        if (!settings.ordered) return tag('ul', {}, items)
        return tag('ol', { start: settings.start === 1 ? undefined : Number(settings.start) }, items)
      }
      case 'quote':
        return tag('blockquote', {}, this.blocks(children))
      case 'code': {
        const code = tag('code', {}, escapeHtml(plainText(children)))
        return tag('pre', { class: 'ws-code', 'data-language': settings.language || undefined, tabindex: 0 }, code)
      }
      case 'divider':
        return '<hr>'
      case 'table':
        return this.table(children as ElementNode[])
      case 'image':
        return this.figure(node, settings)
      case 'gallery':
        return tag('div', { class: this.classes(node) }, this.blocks(children))
      case 'columns':
        return tag('div', { class: this.classes(node) }, this.columns(children as ElementNode[]))
      case 'box':
        return tag('div', { class: this.classes(node) }, title(settings) + this.blocks(children))
      case 'infobox': {
        const image = settings.image ? this.image(String(settings.image), String(settings.title)) : ''
        const attributes = { class: this.classes(node), 'aria-label': String(settings.title) || undefined }
        return tag('aside', attributes, title(settings) + image + this.blocks(children))
      }
      case 'tabs': {
        const tabs = (children as ElementNode[]).map((tab) =>
          tag('section', { class: 'ws-tab' }, title(tab.settings ?? {}) + this.blocks(tab.children)))
        return tag('div', { class: this.classes(node) }, tabs.join(''))
      }
      case 'collapsible': {
        const summary = tag('summary', {}, escapeHtml(String(settings.title)))
        const attributes = { class: this.classes(node), open: settings.open === true }
        return tag('details', attributes, summary + this.blocks(children))
      }
      case 'toc':
        return this.contents(Number(settings.depth))
      case 'notice':
        return tag('div', { class: 'ws-notice', role: 'note' }, title(settings) + tag('p', {}, escapeHtml(String(settings.text))) + this.blocks(children))
      default:
        throw new Error(`There is no way to render the element "${node.type}".`)
    }
  }

  private classes(node: ElementNode, naturalWidth?: number): string {
    return elementLook(node, this.options.registry, naturalWidth)
      .map((part) => (typeof part === 'string' ? part : this.sheet.add(`${part.property}:${part.value}`))).join(' ')
  }

  private columns(nodes: ElementNode[]): string {
    return nodes.map((node) => tag('div', { class: this.classes(node) }, this.blocks(node.children))).join('')
  }

  private table(rows: ElementNode[]): string {
    const [header, ...body] = rows.map((row, index) => {
      const cells = (row.children as ElementNode[]).map((cell) => {
        const align = cell.settings?.align
        const attributes = { scope: index === 0 ? 'col' : undefined, class: align ? `ws-cell-${align}` : undefined }
        return tag(index === 0 ? 'th' : 'td', attributes, this.inline(cell.children ?? []))
      })
      return tag('tr', {}, cells.join(''))
    })
    const content = tag('thead', {}, header!) + (body.length > 0 ? tag('tbody', {}, body.join('')) : '')
    return tag('div', { class: 'ws-table', tabindex: 0, role: 'region', 'aria-label': 'Table' }, tag('table', {}, content))
  }

  private figure(node: ElementNode, settings: Settings): string {
    const classes = this.classes(node, this.options.resolveFile(String(settings.file))?.width)
    const caption = settings.caption ? tag('figcaption', {}, escapeHtml(String(settings.caption))) : ''
    const image = this.image(String(settings.file), String(settings.alt))
    return tag('figure', { class: classes }, image + caption)
  }

  private image(name: string, alt: string): string {
    const file = this.options.resolveFile(name)
    if (!file) return tag('p', { class: 'ws-missing-file' }, `Image not found: ${escapeHtml(name)}`)
    return openTag('img', { src: file.url, width: file.width, height: file.height, alt, loading: 'lazy' })
  }

  private contents(depth: number): string {
    const list = renderContents([...this.headings.values()], depth)
    return list && tag('nav', { class: 'ws-toc', 'aria-label': 'Contents' }, list)
  }

  /** Text next to each other with the same link becomes one link. */
  private inline(nodes: PageNode[]): string {
    let result = ''
    let index = 0
    while (index < nodes.length) {
      const href = linkOf(nodes[index]!)
      let end = index + 1
      while (href !== undefined && end < nodes.length && linkOf(nodes[end]!) === href) end++
      const content = nodes.slice(index, end).map((node) => this.inlineNode(node)).join('')
      result += href === undefined ? content : this.link(href, content)
      index = end
    }
    return result
  }

  private inlineNode(node: PageNode): string {
    if (node.type === 'text') {
      const { text, marks = [] } = node as TextNode
      return marks.reduceRight(
        (content, mark) => (mark.type === 'link' ? content : tag(MARK_TAGS[mark.type], {}, content)), escapeHtml(text))
    }
    if (node.type === 'break') return '<br>'
    if (node.type === 'footnote') return this.note(node as ElementNode)
    throw new Error(`There is no way to render the element "${node.type}".`)
  }

  private link(href: string, content: string): string {
    if (/^https?:/i.test(href)) return tag('a', { href, rel: 'nofollow ugc noopener' }, content)
    if (/^mailto:/i.test(href)) return tag('a', { href }, content)
    const hash = href.indexOf('#')
    const path = hash < 0 ? href : href.slice(0, hash)
    const section = hash < 0 ? '' : href.slice(hash + 1)
    const missing = path !== '' && !this.options.pageExists(decode(path))
    const target = section ? `${path}#${this.sectionId(decode(section), path === '')}` : path
    if (!missing) return tag('a', { href: target }, content)
    return tag('a', { class: 'ws-missing', href: target }, `${content}<span class="ws-hidden"> (page does not exist yet)</span>`)
  }

  /** Authors write heading text, but may also paste an address copied from the browser, which already has the prefix. */
  private sectionId(section: string, onThisPage: boolean): string {
    const id = `s-${slugify(section)}`
    if (!section.startsWith('s-')) return id
    const ids = [...this.headings.values()].map((entry) => entry.id)
    return onThisPage && ids.includes(id) ? id : `s-${slugify(section.slice(2))}`
  }

  private note(node: ElementNode): string {
    const number = this.notes.push('')
    this.notes[number - 1] = this.inline(node.children ?? [])
    return tag('sup', { class: 'ws-note' }, tag('a', { id: `r-${number}`, href: `#n-${number}` }, String(number)))
  }

  private noteList(): string {
    if (this.notes.length === 0) return ''
    const items = this.notes.map((content, index) => {
      const back = tag('a', { href: `#r-${index + 1}`, 'aria-label': 'Back to text' }, '\u21a9\ufe0e')
      return tag('li', { id: `n-${index + 1}` }, `${content} ${back}`)
    })
    return tag('section', { class: 'ws-notes', 'aria-label': 'Footnotes' }, tag('ol', {}, items.join('')))
  }
}

function title(settings: Settings): string {
  return settings.title ? tag('p', { class: 'ws-title' }, escapeHtml(String(settings.title))) : ''
}

function linkOf(node: PageNode): string | undefined {
  if (node.type !== 'text') return undefined
  const link = (node as TextNode).marks?.find((mark): mark is Extract<Mark, { type: 'link' }> => mark.type === 'link')
  return link?.href
}

/** Text without formatting and footnotes. */
function plainText(nodes: PageNode[]): string {
  return nodes.map((node) => (node.type === 'text' ? (node as TextNode).text : node.type === 'break' ? ' ' : '')).join('')
}

/** The list of headings down to a level, or nothing if there are none. */
export function renderContents(headings: HeadingEntry[], depth: number): string {
  const entries = headings.filter((entry) => entry.level <= depth && entry.text.trim() !== '')
  return entries.length > 0 ? contentsList(entries) : ''
}

/** Nests entries under the closest earlier entry with a higher heading. Skipped levels do not add empty lists. */
function contentsList(entries: HeadingEntry[]): string {
  let items = ''
  let index = 0
  while (index < entries.length) {
    const entry = entries[index]!
    let end = index + 1
    while (end < entries.length && entries[end]!.level > entry.level) end++
    const nested = end > index + 1 ? contentsList(entries.slice(index + 1, end)) : ''
    items += tag('li', {}, tag('a', { href: `#${entry.id}` }, escapeHtml(entry.text)) + nested)
    index = end
  }
  return tag('ul', {}, items)
}

/** Undoes percent-encoding. Text that is not valid encoding is returned as it is. */
function decode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}
