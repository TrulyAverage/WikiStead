import type { RequestEvent } from '@sveltejs/kit'
import { type Author, checkTags, type Content, type MergePart, Problem, type Seen, type ThemeChoice } from '@wikistead/core'
import { openRegistry, type ElementNode, type PageDocument, validateDocument } from '@wikistead/document'
import { serializeMarkup } from '@wikistead/markup'
import { core } from './app.ts'
import { type Fields, readSeen, UUID } from './forms.ts'
import { render, type Rendered } from './pages.ts'
import { currentWiki } from './place.ts'

/** Everything the form for a page contains. */
export interface Draft {
  pageId: string
  /** The revision the person started from. */
  base: string
  /** Their waiting change that they go on with, and its version. */
  own: string
  address: string
  title: string
  text: string
  tags: string
  /** The theme chosen for this page, or nothing. */
  theme: string
  summary: string
}

export interface ConflictView {
  /** Who saved the page last. */
  by?: Author
  revision: number
  title: string | { mine: string; theirs: string }
  tags: string
  theme: ThemeChoice
  css: string
  sheets: string[]
  /** `source` is what the form sends back, so that nothing has to be kept on the server. */
  parts: ({ source: string } & ({ kind: 'settled' } | { kind: 'conflict'; mine: string; theirs: string }))[]
}

const NAMES = ['pageId', 'base', 'own', 'address', 'title', 'text', 'tags', 'theme', 'summary'] as const

export const readDraft = (field: Fields) => Object.fromEntries(NAMES.map((name) => [name, field(name)])) as unknown as Draft

export async function readInput(event: RequestEvent, { pageId, title, text, tags, theme, summary, own }: Draft): Promise<Content & { summary: string; own?: Seen }> {
  const result = await core.pages.parse(event.locals.actor, (await currentWiki(event)).id, text, { pageId: UUID.test(pageId) ? pageId : undefined, own: readSeen(own) })
  if (!result.ok) {
    const count = result.problems.length
    throw new Problem('markup', `The text has ${count === 1 ? 'a mistake' : `${count} mistakes`}. Nothing is saved yet.`, { field: 'text', details: { problems: result.problems.slice(0, 50) } })
  }
  return { title, tags: checkTags(tags), theme: theme || null, document: result.document, summary, own: readSeen(own) }
}

/** Counts images that people who cannot see them would know nothing about. */
export function missingDescriptions(document: PageDocument): number {
  let count = 0
  const look = (nodes: ElementNode[]) => {
    for (const { type, settings, children } of nodes) {
      if (type === 'image' && !settings?.alt) count++
      if (children) look(children as ElementNode[])
    }
  }
  look(document.children)
  return count
}

const documentOf = (children: ElementNode[]): PageDocument => ({ version: 1, children })

/** Prepares the choices after two people changed the same part. `change` is the waiting change they are about, if any. */
export async function showConflict(event: RequestEvent, details: Record<string, unknown>, change?: string): Promise<ConflictView> {
  const { parts, title, tags, theme, revision, by } = details as { parts: MergePart[]; title: ConflictView['title']; tags: string[]; theme: ThemeChoice; revision: number; by: Author }
  const { id } = await currentWiki(event)
  const sides = parts.flatMap((part) => (part.kind === 'conflict' ? [part.mine, part.theirs] : []))
  // Rendered as one page, so that they share one set of rules. Every side then gets its own piece of it.
  const rendered = await renderPieces(event, id, sides, change)
  let next = 0
  return {
    by, revision, title, tags: tags.join(', '), theme, css: rendered.css, sheets: rendered.sheets,
    parts: parts.map((part) => part.kind === 'settled'
      ? { kind: 'settled', source: JSON.stringify(part.elements) }
      : { kind: 'conflict', source: JSON.stringify([part.mine, part.theirs]), mine: rendered.pieces[next++]!, theirs: rendered.pieces[next++]! }),
  }
}

/** Rules are numbered for each page, so several pages on one screen get names of their own. */
export const setApart = ({ html, css }: Pick<Rendered, 'html' | 'css'>, index: number) => ({
  html: html.replace(/ class="[^"]*"/g, (names) => names.replace(/\bws-v(\d+)/g, `ws-v${index}-$1`)).replace(/ (id|href)="(#?)([srn]-)/g, ` $1="$2p${index}-$3`),
  css: css.replace(/\.ws-v(\d+)/g, `.ws-v${index}-$1`),
})

async function renderPieces(event: RequestEvent, wikiId: string, pieces: ElementNode[][], change?: string): Promise<{ css: string; sheets: string[]; pieces: string[] }> {
  const results: Rendered[] = []
  for (const piece of pieces) results.push(await render(event, wikiId, documentOf(piece), { change }))
  const apart = results.map(setApart)
  return { sheets: [...new Set(results.flatMap(({ sheets }) => sheets))], pieces: apart.map(({ html }) => html), css: apart.map(({ css }) => css).join('') }
}

/** Puts the parts together the way the person chose. */
export function resolveConflict(field: Fields): { text: string; title: string; theme: string } {
  const outdated = () => new Problem('invalid', 'This form is out of date. Reload the page and try again.')
  const elements: ElementNode[] = []
  for (let index = 0; field(`part-${index}`); index++) {
    let part: unknown
    try {
      part = JSON.parse(field(`part-${index}`))
    } catch {
      throw outdated()
    }
    if (!Array.isArray(part)) throw outdated()
    if (!Array.isArray(part[0]) && !Array.isArray(part[1])) {
      elements.push(...part)
      continue
    }
    const [mine, theirs] = part as [ElementNode[], ElementNode[]]
    const choice = field(`choice-${index}`)
    if (!['mine', 'theirs', 'both'].includes(choice)) throw new Problem('invalid', 'Choose a version for every difference.', { field: `choice-${index}` })
    if (choice !== 'theirs') elements.push(...mine)
    if (choice !== 'mine') elements.push(...theirs)
  }
  const checked = validateDocument(documentOf(elements), openRegistry)
  if (!checked.ok) throw outdated()
  const title = field('title-choice') === 'theirs' ? field('title-theirs') : field('title')
  return { text: serializeMarkup(checked.document, openRegistry), title, theme: field('theme-choice') === 'theirs' ? field('theme-theirs') : field('theme') }
}

