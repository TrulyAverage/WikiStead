import { coreRegistry, isText, normalizeDocument, openRegistry, ownName, type PageDocument, type PageNode, validateDocument } from '@wikistead/document'
import { checkMarkupSize } from '@wikistead/markup'
import { checkLine } from './names.ts'
import { checkTags, formatPageName, type PageName, parsePageName, suggestPageName } from './page-names.ts'
import { Problem } from './problem.ts'
import type { Content } from './versions.ts'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

/** Checks what someone wants to store and brings it into canonical form. Whether the wiki has the elements on it is another question. */
export function checkContent(input: Content): Content {
  const title = checkLine('title', input.title, { min: 1, max: 200 })
  const tags = checkTags(input.tags.join(','))
  const result = validateDocument(input.document, openRegistry)
  if (!result.ok) throw new Problem('invalid', result.problems[0]!.message, { field: 'text', details: { problems: result.problems.slice(0, 100) } })
  const document = normalizeDocument(result.document, openRegistry)
  // The code editor could not open a page whose markup is too long.
  const tooLong = checkMarkupSize(document, openRegistry)
  if (tooLong) throw new Problem('invalid', tooLong, { field: 'text' })
  return { title, tags, theme: checkTheme(input.theme), document }
}

/** Whether the theme exists is another question, because someone may remove it while a page is being written. */
function checkTheme(theme: string | null | undefined): string | null {
  if (theme !== null && theme !== undefined && !UUID.test(theme)) throw new Problem('invalid', 'Choose a theme from the list.', { field: 'theme' })
  return theme ?? null
}

export const checkSummary = (summary: string) => checkLine('summary', summary, { min: 0, max: 300 })

function* walk(nodes: PageNode[], skip: string[] = []): Generator<PageNode> {
  for (const node of nodes) {
    if (skip.includes(node.type)) continue
    yield node
    if (!isText(node) && node.children) yield* walk(node.children, skip)
  }
}

/** Reads the address of a page out of a link such as `/guide:first-steps#part`. */
export function pageOfLink(href: string): PageName | null {
  if (!/^\/(?!\/|-\/)/.test(href)) return null
  const path = href.slice(1).split(/[?#]/)[0]!
  try {
    return path === '' ? { category: '', name: 'home' } : parsePageName(decodeURIComponent(path))
  } catch {
    return null
  }
}

/** The pages of this wiki a page links to. */
export function linksOf(document: PageDocument): PageName[] {
  const found = new Map<string, PageName>()
  for (const node of walk(document.children)) {
    if (!isText(node)) continue
    for (const mark of node.marks ?? []) {
      const page = mark.type === 'link' ? pageOfLink(mark.href) : null
      if (page) found.set(formatPageName(page), page)
    }
  }
  return [...found.values()]
}

const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg)$/i

/** The names of the images a page shows. In an element that the wiki made, every value that looks like one counts. */
export function imagesOf(document: PageDocument): string[] {
  const found = new Set<string>()
  for (const node of walk(document.children)) {
    if (isText(node)) continue
    if (ownName(node.type) !== null) for (const value of Object.values(node.settings ?? {})) if (IMAGE.test(String(value))) found.add(String(value))
    for (const [name, declaration] of Object.entries(coreRegistry.get(node.type)?.settings ?? {})) {
      const value = declaration.kind === 'image' && node.settings?.[name]
      if (typeof value === 'string' && value) found.add(value)
    }
  }
  return [...found]
}

function plainText(document: PageDocument, length: number, skip: string[]): string {
  let text = ''
  for (const node of walk(document.children, skip)) {
    if (isText(node)) text += node.text
    else if (node.type === 'break' || coreRegistry.get(node.type)?.placement !== 'inline') text += ' '
    if (text.length > length) break
  }
  return text.replace(/\s+/g, ' ').trim()
}

/** All text of a page that people can read, for searching. */
export function searchableText(document: PageDocument): string {
  const parts: string[] = []
  const add = (nodes: PageNode[]) => {
    for (const node of nodes) {
      if (isText(node)) {
        parts.push(node.text)
        continue
      }
      parts.push(' ')
      if (ownName(node.type) !== null) parts.push(Object.values(node.settings ?? {}).join(' '), ' ')
      for (const [name, declaration] of Object.entries(coreRegistry.get(node.type)?.settings ?? {})) {
        // The language of code is not shown to anyone.
        if (declaration.kind === 'text' && name !== 'language' && node.settings?.[name]) parts.push(String(node.settings[name]), ' ')
      }
      add(node.children ?? [])
      parts.push(' ')
    }
  }
  add(document.children)
  return parts.join('').replace(/\s+/g, ' ').trim()
}

/** The first characters of a page's text, for link previews. Ends at a word if it has to be cut. */
export function excerptOf(document: PageDocument, length: number): string {
  const text = plainText(document, length * 3, ['infobox', 'footnote']) || plainText(document, length * 3, [])
  if (text.length <= length) return text
  const cut = text.slice(0, length - 1).replace(/[\ud800-\udbff]$/, '')
  return `${cut.includes(' ') ? cut.slice(0, cut.lastIndexOf(' ')) : cut}…`
}

const ENDINGS: Record<string, string> = { jpeg: 'jpg' }

/** Brings the name of an image into the form it is stored in. */
export function imageName(name: string, type?: string): string {
  const base = name.split(/[/\\]/).at(-1)!
  const dot = base.lastIndexOf('.')
  const [stem, given] = dot > 0 ? [base.slice(0, dot), base.slice(dot + 1).toLowerCase()] : [base, '']
  const ending = type ?? given
  return `${suggestPageName(stem, 'image')}${ending ? `.${ENDINGS[ending] ?? ending}` : ''}`
}
