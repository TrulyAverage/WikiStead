import {
  checkHref, checkSetting, type ElementNode, type Field, fieldAlone, isText, LIMITS, linkOf, type Mark, type OwnElement, ownName, type PageDocument, type PageNode, readValue, replaceFields,
  type Settings, type TextNode, typeOfOwn,
} from '@wikistead/document'
import { shownRegistry } from './registries.ts'
import { isContent } from './template.ts'

/** An own element with what it shows. */
export interface Template extends OwnElement {
  document: PageDocument
  /** Names it had before. Pages can still use them, and CSS can still name their classes. */
  formerNames?: string[]
}

/** How many own elements can use each other in a row. */
const MOST_LEVELS = 5
/** How many former names still have a class. */
const MOST_FORMER = 20
/** How deep a page can be once everything is filled in. Each level of it is one more call while it is written. */
const MOST_DEPTH = 100

/** The own elements that are used here directly. */
export function namesIn(document: PageDocument): string[] {
  const names = new Set<string>()
  const visit = (nodes: PageNode[]) => {
    for (const node of nodes) {
      if (isText(node)) continue
      const name = ownName(node.type)
      if (name !== null) names.add(name)
      if (node.children) visit(node.children)
    }
  }
  visit(document.children)
  return [...names].sort()
}

/**
 * Puts what each own element shows in its place, as a page for `shownRegistry`. This works on pages that were read
 * before, and never looks at its own result, so nothing that people fill in can be read as code or as a field.
 */
export function fillElements(document: PageDocument, find: (name: string) => Template | null): PageDocument {
  if (namesIn(document).length === 0) return document
  return { version: 1, children: new Filler(find).blocks(document.children, null, 1) as ElementNode[] }
}

class TooLarge extends Error {}

/** What is around the current position in an own element. Null on the page itself. */
interface Around {
  values: Map<string, { field: Field; value: string }>
  content: PageNode[]
  /** The names of the elements that this one is in. */
  within: string[]
}

class Filler {
  private readonly find: (name: string) => Template | null
  private nodes = 0
  private characters = 0

  constructor(find: (name: string) => Template | null) {
    this.find = find
  }

  blocks(nodes: PageNode[], around: Around | null, depth: number): PageNode[] {
    const result: PageNode[] = []
    for (const node of nodes) this.add(result, node, around, depth)
    return result
  }

  private add(result: PageNode[], node: PageNode, around: Around | null, depth: number): void {
    // What people wrote on the page itself is never left out.
    if (++this.nodes > LIMITS.nodes && around) throw new TooLarge()
    if (isText(node)) {
      const text = this.text(node, around)
      if (text) result.push(text)
      return
    }
    const name = ownName(node.type)
    if (name !== null) return void result.push(this.element(name, node, around, depth))
    if (around) {
      if (isContent(node)) {
        for (const child of around.content) result.push(child)
        return
      }
      if (node.type === 'show') {
        if (shows(node, around)) for (const child of node.children ?? []) this.add(result, child, around, depth)
        return
      }
    }
    const children = this.blocks(node.children ?? [], node.type === 'code' ? null : around, depth + 1)
    if (!around) return void result.push(node.children ? { ...node, children } : node)
    const settings = this.settings(node, around)
    const { content } = shownRegistry.get(node.type)!
    if (settings === null || (typeof content === 'object' && children.length < content.min)) return
    if (children.length === 0 && EMPTY.includes(node.type)) return
    const element: ElementNode = { type: node.type }
    if (Object.keys(settings).length > 0) element.settings = settings
    if (children.length > 0) element.children = children
    result.push(element)
  }

  private element(name: string, node: ElementNode, around: Around | null, depth: number): ElementNode {
    const given = Object.fromEntries(Object.entries(node.settings ?? {}).map(([name, value]) => [name, around ? this.replace(String(value), around) : String(value)]))
    const template = this.find(name)
    const within = around?.within ?? []
    const content = this.blocks(node.children ?? [], around, depth + 1)
    const notice = (text: string, children = content): ElementNode => ({
      type: 'notice', settings: { title: template?.label ?? shownRegistry.get(node.type)!.label, text }, ...(children.length > 0 && { children }),
    })
    if (!template) return notice(`This wiki has no element called "${name}".`, [...listOf(given), ...content])
    if (within.includes(template.name)) return notice(`${template.label} contains itself, so it is not shown here.`)
    if (within.length >= MOST_LEVELS || depth > MOST_DEPTH) return notice(`${template.label} is inside too many other elements.`)
    const values = new Map(template.fields.map((field) => [field.name, { field, value: valueOf(field, given) }]))
    try {
      const children = this.blocks(template.document.children, { values, content, within: [...within, template.name] }, depth + 1)
      const former = template.formerNames?.slice(0, MOST_FORMER).join(' ')
      return { type: typeOfOwn(template.name), ...(former && { settings: { former } }), ...(children.length > 0 && { children }) }
    } catch (error) {
      if (!(error instanceof TooLarge)) throw error
      return notice('This page is too large to show all of its elements.')
    }
  }

  private text(node: TextNode, around: Around | null): TextNode | null {
    this.count(node.text, around)
    if (!around) return node
    const text = this.replace(node.text, around)
    if (text === '') return null
    if (!node.marks?.length) return { type: 'text', text }
    const marks = node.marks.flatMap((mark): Mark[] => {
      if (mark.type !== 'link') return [mark]
      const href = this.href(mark.href, around)
      return href === null ? [] : [{ ...mark, href }]
    })
    return marks.length > 0 ? { type: 'text', text, marks } : { type: 'text', text }
  }

  private href(href: string, around: Around): string | null {
    const alone = fieldAlone(href)
    const filled = alone !== null && around.values.has(alone)
      ? linkOf(around.values.get(alone)!.value.trim())
      : replaceFields(href, (name) => (around.values.has(name) ? encodeURIComponent(around.values.get(name)!.value) : null))
    return filled === null || checkHref(filled) !== null ? null : filled
  }

  /** The settings of an element with the fields filled in. Null if it cannot be shown without one of them. */
  private settings(node: ElementNode, around: Around): Settings | null {
    const settings: Settings = {}
    if (!node.settings) return settings
    const declaration = shownRegistry.get(node.type)!
    for (const [name, setting] of Object.entries(declaration.settings)) {
      let value = node.settings[name]
      if (value === undefined) continue
      if (typeof value === 'string' && setting.kind === 'text') value = this.replace(value, around).slice(0, setting.maxLength).toWellFormed()
      else {
        const alone = fieldAlone(value)
        const found = alone === null ? undefined : around.values.get(alone)
        if (found) value = readValue(found.field, found.value) ?? setting.default
      }
      if (checkSetting(setting, value) !== null) {
        if (!('required' in setting && setting.required)) continue
        if (setting.kind === 'image') return null
        value = declaration.label
      }
      if (value !== setting.default) settings[name] = value
    }
    return settings
  }

  private replace(text: string, around: Around): string {
    return replaceFields(text, (name) => {
      const found = around.values.get(name)
      if (!found) return null
      const shown = found.field.kind === 'toggle' ? (found.value === 'true' ? 'Yes' : 'No') : found.value
      this.count(shown, around)
      return shown
    })
  }

  private count(text: string, around: Around | null): void {
    this.characters += text.length
    if (this.characters > LIMITS.textLength && around) throw new TooLarge()
  }
}

/** Elements that are not there at all when nothing is in them. */
const EMPTY = ['paragraph', 'heading', 'footnote']

function valueOf(field: Field, given: Record<string, string>): string {
  const value = Object.hasOwn(given, field.name) ? given[field.name]! : field.start
  // A switch that is only named is on, as in every other element.
  if (field.kind === 'toggle' && value === '' && Object.hasOwn(given, field.name)) return 'true'
  return readValue(field, value) === null ? field.start : value
}

function shows(node: ElementNode, { values }: Around): boolean {
  const found = values.get(String(node.settings?.when))
  if (!found) return false
  const is = node.settings?.is
  if (is !== undefined && is !== '') return found.value === is
  return found.field.kind === 'toggle' ? found.value === 'true' : found.value.trim() !== ''
}

/** What was filled in for an element that is gone. */
function listOf(given: Record<string, string>): ElementNode[] {
  const filled = Object.entries(given).filter(([, value]) => value !== '')
  if (filled.length === 0) return []
  return [{
    type: 'list', children: filled.map(([name, value]) => ({
      type: 'listItem', children: [{ type: 'paragraph', children: [{ type: 'text', text: `${name}:`, marks: [{ type: 'bold' }] }, { type: 'text', text: ` ${value}` }] }],
    })),
  }]
}
