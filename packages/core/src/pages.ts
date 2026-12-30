import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { type Queries, schema } from '@wikistead/db'
import { coreRegistry } from '@wikistead/document'
import { parseMarkup, type ParseResult, serializeMarkup } from '@wikistead/markup'
import { and, asc, count, eq, gt, isNull, type SQL, sql } from 'drizzle-orm'
import { type Entry, enter, findEntry, pending, requireVerified } from './access.ts'
import { checkContent, checkSummary } from './content.ts'
import { type Actor, type Context, MINUTE } from './context.ts'
import type { Heavy } from './heavy.ts'
import {
  categoryOfPage, categoryOverrides, enterPage, makeEntry, type PageEntry, type PageRow, refuse, visiblePages,
} from './page-access.ts'
import { formatPageName, type PageName } from './page-names.ts'
import { can } from './permissions.ts'
import { Problem } from './problem.ts'
import { countAttempt } from './rate-limits.ts'
import { addContent, type Author, authorOf, countChange, findRevision, readContent, revise, type StoredContent } from './revise.ts'
import { type Content, fingerprint } from './versions.ts'

const { categories, pageContents, pages, redirects, revisions } = schema

export interface PageRef extends PageName {
  id: string
}

export interface PageView extends PageRef, Content {
  revision: number
  changedAt: Date
  changedBy: Author
  can: Record<'edit' | 'rename' | 'delete' | 'upload' | 'moderate' | 'manage', boolean>
}

export type Found =
  | { kind: 'page'; page: PageView }
  | { kind: 'redirect'; to: PageName }
  | { kind: 'missing'; mayCreate: boolean }

export type PageInput = Content & { summary: string }
export interface PageEntryInList extends PageRef {
  title: string
}

export const LIST_SIZE = 50
const RETRIES = 10

const refOf = ({ id, category, name }: PageRow): PageRef => ({ id, category, name })
const addressIs = ({ category, name }: PageName): SQL => and(eq(pages.category, category), eq(pages.name, name))!

const starter = ([['home', 'Welcome'], ['guide', 'How to write here']] as const).map(([name, title]) => {
  const result = parseMarkup(readFileSync(new URL(`./starter/${name}.md`, import.meta.url), 'utf8'), coreRegistry)
  if (!result.ok) throw new Error(`The page ${name} for new wikis has a mistake in line ${result.problems[0]!.line}.`)
  return { name, content: { title, tags: [], document: result.document } }
})

/** Gives a new wiki its first pages. */
export async function addStarterPages(context: Context, queries: Queries, wikiId: string, actor: Actor): Promise<void> {
  for (const { name, content } of starter) await insertPage(context, queries, wikiId, { category: '', name }, actor, content, '')
}

/** Returns null if the address is taken. */
async function insertPage(
  context: Context, queries: Queries, wikiId: string, { category, name }: PageName, actor: Actor, content: Content, summary: string,
): Promise<PageRow | null> {
  const contentId = randomUUID()
  const at = context.now()
  const [page] = await queries.insert(pages).values({ wikiId, category, name, contentId, revision: 1, createdAt: at, changedAt: at })
    .onConflictDoNothing({ target: [pages.wikiId, pages.category, pages.name], where: isNull(pages.deletedAt) }).returning()
  if (!page) return null
  await addContent(queries, page.id, content, contentId)
  await queries.insert(revisions).values({
    wikiId, pageId: page.id, number: 1, kind: 'create', contentId, category, name, authorId: actor.accountId, summary, createdAt: at,
  })
  return page as PageRow
}

/** Finds the page at an address, whoever may see it. */
export async function pageAt(queries: Queries, entry: Entry, address: PageName): Promise<PageEntry | null> {
  const [row] = await queries.select().from(pages).where(and(eq(pages.wikiId, entry.wiki.id), addressIs(address), isNull(pages.deletedAt)))
  return row ? makeEntry(entry, row as PageRow, await categoryOverrides(queries, entry.wiki.id, row.category)) : null
}

/** Finds the page a former address leads to, whoever may see it. */
export async function redirectAt(queries: Queries, entry: Entry, { category, name }: PageName): Promise<PageEntry | null> {
  const [row] = await queries.select({ page: pages }).from(redirects)
    .innerJoin(pages, eq(pages.id, redirects.pageId))
    .where(and(eq(redirects.wikiId, entry.wiki.id), eq(redirects.category, category), eq(redirects.name, name), isNull(pages.deletedAt)))
  return row ? makeEntry(entry, row.page as PageRow, await categoryOverrides(queries, entry.wiki.id, row.page.category)) : null
}

export const pageExists = (visible: boolean) => new Problem(
  'page-exists', visible ? 'There is already a page at this address.' : 'This address cannot be used. Choose another one.', { field: 'address', details: { visible } },
)

/** Refuses an address that already leads to another page. Check this after taking the address, so that nobody slips in between. */
export async function refuseOldAddress(queries: Queries, entry: Entry, address: PageName, exceptId?: string): Promise<void> {
  const old = await redirectAt(queries, entry, address)
  if (!old || old.page.id === exceptId) return
  const visible = old.may('view')
  throw new Problem('old-address', visible
    ? `This is an old address of the page ${formatPageName(old.page)}. Remove it there first, or choose another one.`
    : 'This address cannot be used. Choose another one.', { field: 'address', details: { page: visible ? formatPageName(old.page) : null } })
}

export function createPages(context: Context, heavy: Heavy) {
  const { db } = context

  async function view(entry: PageEntry): Promise<PageView> {
    const { page, may } = entry
    const [content, revision] = await Promise.all([readContent(db, page.contentId), findRevision(db, page.id, page.revision)])
    return {
      ...refOf(page), title: content.title, tags: content.tags, document: content.document,
      revision: page.revision, changedAt: page.changedAt, changedBy: authorOf(revision!.author),
      can: {
        edit: may('edit'), rename: may('rename'), delete: may('delete'), upload: may('upload'), moderate: may('moderate'), manage: may('manage'),
      },
    }
  }

  return {
    /** What someone finds at an address. */
    async find(actor: Actor | null, wikiId: string, address: PageName): Promise<Found> {
      const entry = await findEntry(db, actor, wikiId)
      if (entry.wiki.status === 'pending' && !entry.member) throw pending()
      const found = await pageAt(db, entry, address)
      if (found?.may('view')) return { kind: 'page', page: await view(found) }
      const old = found ? null : await redirectAt(db, entry, address)
      if (old?.may('view')) return { kind: 'redirect', to: { category: old.page.category, name: old.page.name } }
      // Whoever may not read the wiki gets the same notice as everywhere else on it.
      if (!can(entry.role, 'view', entry.wiki.permissions)) await enter(db, actor, wikiId, 'view')
      return { kind: 'missing', mayCreate: can(entry.role, 'create', entry.wiki.permissions, await categoryOverrides(db, wikiId, address.category)) }
    },

    async create(actor: Actor | null, wikiId: string, address: PageName, input: PageInput): Promise<PageRef> {
      const entry = await findEntry(db, actor, wikiId)
      if (entry.wiki.status === 'pending' && !entry.member) throw pending()
      const mayCreate = async (queries: Queries, { role, wiki }: Entry) => {
        if (!can(role, 'create', wiki.permissions, await categoryOverrides(queries, wikiId, address.category))) refuse(actor)
      }
      await mayCreate(db, entry)
      const person = requireVerified(actor)
      const content = checkContent(input)
      const summary = checkSummary(input.summary)
      await countChange(context, person, entry)

      return db.transaction(async (tx) => {
        const entry = await findEntry(tx, actor, wikiId)
        await mayCreate(tx, entry)
        const page = await insertPage(context, tx, wikiId, address, person, content, summary)
        if (page) {
          await refuseOldAddress(tx, entry, address)
          return refOf(page)
        }
        const existing = await pageAt(tx, entry, address)
        const first = existing?.page.revision === 1 ? await findRevision(tx, existing.page.id, 1) : null
        // Someone who presses the button twice has made one page.
        const again = first?.revision.authorId === person.accountId
          && context.now().getTime() - first.revision.createdAt.getTime() < MINUTE && same(first.content, content)
        if (again) return refOf(existing!.page)
        throw pageExists(existing?.may('view') ?? false)
      })
    },

    /** Saves a page. `base` is the revision the person started from. Changes made by others since then are kept. */
    async save(actor: Actor | null, pageId: string, input: PageInput & { base: number }): Promise<{ revision: number; merged: boolean; changed: boolean }> {
      const entry = await enterPage(db, actor, pageId, 'edit')
      const person = requireVerified(actor)
      const mine = checkContent(input)
      const summary = checkSummary(input.summary)
      const base = await findRevision(db, pageId, input.base)
      if (!base) throw new Problem('invalid', 'This form is out of date. Reload the page and try again.')
      await countChange(context, person, entry)

      // Merging can take a while, so the page is locked only afterwards. If it changed again meanwhile, start over.
      for (let attempt = 0; attempt < RETRIES; attempt++) {
        const { page } = await enterPage(db, actor, pageId, 'edit')
        const current = await readContent(db, page.contentId)
        const result = await combine(page, base.content, mine, current)
        const saved = await db.transaction(async (tx) => {
          const { page: locked } = await enterPage(tx, actor, pageId, 'edit', { lock: true })
          if (locked.revision !== page.revision) return null
          if (same(result.content, current)) return { revision: page.revision, merged: false, changed: false }
          const contentId = await addContent(tx, pageId, result.content)
          return { revision: await revise(context, tx, person, locked, { kind: 'edit', summary, contentId }), merged: result.merged, changed: true }
        })
        if (saved) return saved
      }
      throw new Problem('busy', 'Other people are saving this page right now. Try again in a moment.')
    },

    /** Which of these pages someone can open, including by a former address. */
    async existing(actor: Actor | null, wikiId: string, addresses: PageName[]): Promise<Set<string>> {
      if (addresses.length === 0) return new Set()
      const entry = await findEntry(db, actor, wikiId)
      if (entry.wiki.status === 'pending' && !entry.member) return new Set()
      const wanted = sql`(select * from jsonb_to_recordset(${JSON.stringify(addresses)}::text::jsonb) as wanted(category text, name text))`
      const open = visiblePages(entry)
      const [direct, former] = await Promise.all([
        db.select({ category: pages.category, name: pages.name }).from(pages).leftJoin(categories, categoryOfPage)
          .where(and(eq(pages.wikiId, wikiId), sql`(${pages.category}, ${pages.name}) in ${wanted}`, open)),
        db.select({ category: redirects.category, name: redirects.name }).from(redirects)
          .innerJoin(pages, eq(pages.id, redirects.pageId)).leftJoin(categories, categoryOfPage)
          .where(and(eq(redirects.wikiId, wikiId), sql`(${redirects.category}, ${redirects.name}) in ${wanted}`, open)),
      ])
      return new Set([...direct, ...former].map(formatPageName))
    },

    /** The text of a page for the code editor. */
    async markup(actor: Actor | null, pageId: string): Promise<string> {
      const { page } = await enterPage(db, actor, pageId, 'view')
      return serializeMarkup((await readContent(db, page.contentId)).document, coreRegistry)
    },

    /** Reads markup. Problems in the text are part of the result. */
    async parse(actor: Actor | null, markup: string): Promise<ParseResult> {
      const { accountId } = requireVerified(actor)
      await countAttempt(context, { key: `parse:${accountId}`, count: 60, period: MINUTE })
      return heavy.parse(markup)
    },

    async list(actor: Actor | null, wikiId: string, filter: { category?: string; tag?: string; after?: string }): Promise<{ pages: PageEntryInList[]; next: string | null }> {
      const entry = await enter(db, actor, wikiId, 'view')
      const [category = '', name = ''] = filter.after?.split(':') ?? []
      const rows = await db.select({ id: pages.id, category: pages.category, name: pages.name, title: pageContents.title }).from(pages)
        .innerJoin(pageContents, eq(pageContents.id, pages.contentId))
        .leftJoin(categories, categoryOfPage)
        .where(and(
          eq(pages.wikiId, wikiId), visiblePages(entry),
          filter.category === undefined ? undefined : eq(pages.category, filter.category),
          filter.tag === undefined ? undefined : sql`${pageContents.tags} @> array[${filter.tag}]::text[]`,
          filter.after === undefined ? undefined : gt(sql`(${pages.category}, ${pages.name})`, sql`(${category}, ${name})`),
        ))
        .orderBy(asc(pages.category), asc(pages.name)).limit(LIST_SIZE + 1)
      const shown = rows.slice(0, LIST_SIZE)
      const last = shown.at(-1)
      return { pages: shown, next: rows.length > LIST_SIZE ? `${last!.category}:${last!.name}` : null }
    },

    /** Categories that contain a page someone may see. The empty name stands for pages without a category. */
    async categories(actor: Actor | null, wikiId: string): Promise<{ name: string; pages: number }[]> {
      const entry = await enter(db, actor, wikiId, 'view')
      return db.select({ name: pages.category, pages: count() }).from(pages).leftJoin(categories, categoryOfPage)
        .where(and(eq(pages.wikiId, wikiId), visiblePages(entry))).groupBy(pages.category).orderBy(asc(pages.category))
    },

    async tags(actor: Actor | null, wikiId: string): Promise<{ name: string; pages: number }[]> {
      const entry = await enter(db, actor, wikiId, 'view')
      const tag = sql<string>`unnest(${pageContents.tags})`
      return db.select({ name: tag.as('tag'), pages: count() }).from(pages)
        .innerJoin(pageContents, eq(pageContents.id, pages.contentId)).leftJoin(categories, categoryOfPage)
        .where(and(eq(pages.wikiId, wikiId), visiblePages(entry))).groupBy(sql`tag`).orderBy(sql`tag`)
    },
  }

  async function combine(page: PageRow, base: StoredContent, mine: Content, current: StoredContent): Promise<{ content: Content; merged: boolean }> {
    if (base.id === current.id || same(base, current) || same(mine, current)) return { content: mine, merged: false }
    const result = await heavy.merge(plain(base), mine, plain(current))
    if (result.ok) return { content: checkContent(result.content), merged: true }
    const { parts, title, tags } = result
    const by = await findRevision(db, page.id, page.revision)
    throw new Problem('conflict', 'Someone else changed the same part of this page. Choose which version to keep.', {
      details: { parts, title, tags, revision: page.revision, by: authorOf(by!.author) },
    })
  }
}

const plain = ({ title, tags, document }: Content): Content => ({ title, tags, document })
export const same = (one: Content, other: Content) => fingerprint(plain(one)) === fingerprint(plain(other))
