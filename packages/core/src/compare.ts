import { coreElements, createRegistry, type ElementNode, type ElementRegistry, isText, type OwnElement, type PageNode, type SettingValue } from '@wikistead/document'
import { namesIn } from '@wikistead/elements'
import { diffArrays, diffLines, diffWordsWithSpace } from 'diff'
import { type Comparison, type ComparisonRow, type Content, fingerprint, type SettingChange } from './versions.ts'

/** One element of a page without the elements inside it. */
interface Line {
  key: string
  label: string
  type: string
  settings: Record<string, SettingValue>
  text: string
  links: string[]
  /** Everything about the text except its words and link addresses. */
  format: string
}

/**
 * Lists what changed from one version of a page to another. Both have to be in canonical form. `own` are the
 * elements on them that the wiki made itself, as far as they are known.
 */
export function compareContents(before: Content, after: Content, own: OwnElement[] = []): Comparison {
  const registry = createRegistry(coreElements, { elements: own, kept: [before, after].flatMap(({ document }) => namesIn(document)) })
  const first = flatten(registry, before.document.children, 0)
  const second = flatten(registry, after.document.children, 0)
  const rows: ComparisonRow[] = []
  let [i, j] = [0, 0]
  let removed: Line[] = []
  let added: Line[] = []
  const flush = () => {
    rows.push(...pair(registry, removed, added))
    removed = []
    added = []
  }
  for (const change of diffArrays(first.map((line) => line.key), second.map((line) => line.key))) {
    const { length } = change.value
    if (change.removed) removed.push(...first.slice(i, i += length))
    else if (change.added) added.push(...second.slice(j, j += length))
    else {
      flush()
      rows.push({ kind: 'same', count: length })
      i += length
      j += length
    }
  }
  flush()
  return {
    title: before.title === after.title ? null : { before: before.title, after: after.title },
    tags: { added: after.tags.filter((tag) => !before.tags.includes(tag)), removed: before.tags.filter((tag) => !after.tags.includes(tag)) },
    // The names are filled in where the database is at hand.
    theme: before.theme === after.theme ? null : { before: { id: before.theme, name: null }, after: { id: after.theme, name: null } },
    rows,
  }
}

function flatten(registry: ElementRegistry, elements: ElementNode[], depth: number, parent?: string): Line[] {
  return elements.flatMap((element, index) => {
    const { type, settings = {}, children = [] } = element
    const { label, content } = registry.get(type)!
    // A list item says nothing by itself, so its first paragraph stands for it.
    if (type === 'listItem' && children[0]?.type === 'paragraph') return flatten(registry, children as ElementNode[], depth, label)
    const own = content === 'inline' || content === 'plain' || type === 'tableRow'
    const line = {
      label: index === 0 && parent ? parent : label, type, settings, ...(own ? read(children) : { text: '', links: [], format: '' }),
    }
    const key = fingerprint({ depth, ...line })
    return [{ key, ...line }, ...(own ? [] : flatten(registry, children as ElementNode[], depth + 1))]
  })
}

function read(nodes: PageNode[]): Pick<Line, 'text' | 'links' | 'format'> {
  const links: string[] = []
  const format: unknown[] = []
  const visit = (nodes: PageNode[]): string => nodes.map((node, index) => {
    if (isText(node)) {
      const marks = (node.marks ?? []).filter((mark) => mark.type !== 'link' || void links.push(mark.href)).map((mark) => mark.type)
      if (marks.length > 0) format.push([node.text, marks])
      return node.text
    }
    if (node.type === 'break') return '\n'
    const inner = visit(node.children ?? [])
    format.push([node.type, node.settings ?? {}, node.type === 'tableCell' ? '' : inner])
    return node.type === 'tableCell' ? `${index > 0 ? ' | ' : ''}${inner}` : ` [${inner}]`
  }).join('')
  const text = visit(nodes)
  return { text, links, format: fingerprint(format) }
}

/** Shows elements of the same type that took each other's place as one change. */
function pair(registry: ElementRegistry, removed: Line[], added: Line[]): ComparisonRow[] {
  const rows: ComparisonRow[] = []
  let next = 0
  for (const line of removed) {
    let row: ComparisonRow | null = null
    for (let index = next; index < added.length && !row; index++) {
      if (added[index]!.type !== line.type) continue
      row = change(registry, line, added[index]!)
      if (!row) break
      rows.push(...added.slice(next, index).map((other) => single(registry, 'added', other)))
      next = index + 1
    }
    rows.push(row ?? single(registry, 'removed', line))
  }
  return [...rows, ...added.slice(next).map((line) => single(registry, 'added', line))]
}

const show = (value: SettingValue): string => (typeof value === 'boolean' ? (value ? 'yes' : 'no') : String(value))

/** The settings of an element in their order, with what they are if nothing is set. */
function declared(registry: ElementRegistry, type: string, settings: Record<string, SettingValue>): { name: string; label: string; usual: SettingValue }[] {
  const { settings: declarations, own } = registry.get(type)!
  const known = [...Object.entries(declarations).map(([name, { label, default: usual }]) => ({ name, label, usual })), ...(own?.fields ?? []).map(({ name, label, start }) => ({ name, label, usual: start }))]
  return [...known, ...Object.keys(settings).filter((name) => !known.some((one) => one.name === name)).map((name) => ({ name, label: name, usual: '' }))]
}

function single(registry: ElementRegistry, kind: 'added' | 'removed', { type, label, settings, text, links }: Line): ComparisonRow {
  return {
    kind, label, text, settings: [
      ...declared(registry, type, settings).filter(({ name }) => settings[name] !== undefined).map(({ name, label }) => ({ label, value: show(settings[name]!) })),
      ...links.map((value) => ({ label: 'Link', value })),
    ],
  }
}

function change(registry: ElementRegistry, before: Line, after: Line): ComparisonRow | null {
  const words = before.text || after.text
    ? diffWordsWithSpace(before.text, after.text).map(({ value, added, removed }) => ({ kind: added ? 'added' as const : removed ? 'removed' as const : 'same' as const, text: value }))
    : []
  // Two texts without a word in common are not one text that changed.
  if (before.text && after.text && !words.some(({ kind, text }) => kind === 'same' && /[\p{L}\p{N}]/u.test(text))) return null
  const settings: SettingChange[] = []
  for (const { name, label, usual } of declared(registry, before.type, { ...before.settings, ...after.settings })) {
    const [old, now] = [before.settings[name] ?? usual, after.settings[name] ?? usual]
    if (old !== now) settings.push({ label, before: show(old), after: show(now) })
  }
  if (fingerprint(before.links) !== fingerprint(after.links)) {
    const gone = before.links.filter((link) => !after.links.includes(link))
    const fresh = after.links.filter((link) => !before.links.includes(link))
    for (let index = 0; index < Math.max(gone.length, fresh.length); index++) {
      settings.push({ label: 'Link', before: gone[index] ?? '', after: fresh[index] ?? '' })
    }
  }
  return { kind: 'changed', label: after.label, settings, words, formatting: before.format !== after.format && before.text === after.text }
}

/** A line that changes, or one that stays and stands next to such a line. */
export interface LineChange {
  kind: 'same' | 'added' | 'removed'
  /** Counted from 1, in the new text unless it was removed from the old one. */
  line: number
  text: string
}

const MOST_LINES = 400
const AROUND = 2

/** Lists the lines in which two texts differ. Null if that are too many to be of use. */
export function compareLines(before: string, after: string): LineChange[] | null {
  const parts = diffLines(before, after, { maxEditLength: 2 * MOST_LINES, ignoreNewlineAtEof: true })
  if (!parts) return null
  const all: LineChange[] = []
  const next = { old: 1, new: 1 }
  for (const { value, added, removed } of parts) {
    const kind = added ? 'added' : removed ? 'removed' : 'same'
    for (const text of value.replace(/\n$/, '').split('\n')) {
      all.push({ kind, line: removed ? next.old : next.new, text })
      if (!added) next.old++
      if (!removed) next.new++
    }
  }
  if (all.filter(({ kind }) => kind !== 'same').length > MOST_LINES) return null
  return all.filter((_, index) => all.slice(Math.max(0, index - AROUND), index + AROUND + 1).some(({ kind }) => kind !== 'same'))
}
