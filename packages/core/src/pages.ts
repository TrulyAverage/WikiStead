import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { type Queries, schema } from '@wikistead/db'
import { coreRegistry } from '@wikistead/document'
import { parseMarkup, type ParseResult, serializeMarkup } from '@wikistead/markup'
import { and, asc, count, desc, eq, gt, isNotNull, isNull, type SQL, sql } from 'drizzle-orm'
import { type Entry, enter, findEntry, holdPerson, isOpen, refuse, requireOpen, requireVerified, writeLog } from './access.ts'
import { checkContent, checkSummary } from './content.ts'
import { type Actor, type Context, MINUTE } from './context.ts'
import { discardFiles } from './file-removal.ts'
import type { Heavy } from './heavy.ts'
import {
  categoryOfPage, categoryOverrides, enterPage, makeEntry, noPage, type PageEntry, type PageRow, pagesOpenFor, visiblePages,
} from './page-access.ts'
import { formatPageName, type PageName, parseCategory } from './page-names.ts'
import { can, checkOverrides, type Overrides, type Permissions, type Role, ROLES } from './permissions.ts'
import { invalid, Problem, violatedConstraint } from './problem.ts'
import { countAttempt } from './rate-limits.ts'
import { addContent, type Author, authorOf, countChange, findRevision, readContent, revise, type StoredContent } from './revise.ts'
import { type Content, fingerprint } from './versions.ts'
import type { License } from './wikis.ts'

const { categories, files, pageContents, pages, redirects, revisions } = schema

export interface PageRef extends PageName {
  id: string
}

export interface PageView extends PageRef, Content {
  revision: number
  changedAt: Date
  changedBy: Author
  /** The license of this text, then those of earlier versions it may contain parts of. */
  licenses: License[]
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
async function pageAt(queries: Queries, entry: Entry, address: PageName): Promise<PageEntry | null> {
  const [row] = await queries.select().from(pages).where(and(eq(pages.wikiId, entry.wiki.id), addressIs(address), isNull(pages.deletedAt)))
  return row ? makeEntry(entry, row as PageRow, await categoryOverrides(queries, entry.wiki.id, row.category)) : null
}

/** Finds the page a former address leads to, whoever may see it. */
async function redirectAt(queries: Queries, entry: Entry, address: PageName): Promise<PageEntry | null> {
  const [row] = await queries.select({ page: pages }).from(redirects)
    .innerJoin(pages, eq(pages.id, redirects.pageId))
    .where(and(redirectIs(entry.wiki.id, address), isNull(pages.deletedAt)))
  return row ? makeEntry(entry, row.page as PageRow, await categoryOverrides(queries, entry.wiki.id, row.page.category)) : null
}

const pageExists = (visible: boolean) => new Problem(
  'page-exists', visible ? 'There is already a page at this address.' : 'This address cannot be used. Choose another one.', { field: 'address', details: { visible } },
)

const redirectIs = (wikiId: string, { category, name }: PageName) =>
  and(eq(redirects.wikiId, wikiId), eq(redirects.category, category), eq(redirects.name, name))

/**
 * Refuses an address that already leads to another page. Leftovers of the page itself or of deleted pages are removed.
 * Call this after taking the address, so that nobody slips in between.
 */
async function claimAddress(queries: Queries, entry: Entry, address: PageName, pageId: string): Promise<void> {
  const old = await redirectAt(queries, entry, address)
  if (!old || old.page.id === pageId) return void await queries.delete(redirects).where(redirectIs(entry.wiki.id, address))
  const visible = old.may('view')
  throw new Problem('old-address', visible
    ? `This is an old address of the page ${formatPageName(old.page)}. Remove it there first, or choose another one.`
    : 'This address cannot be used. Choose another one.', { field: 'address', details: { page: visible ? formatPageName(old.page) : null } })
}

export function createPages(context: Context, heavy: Heavy) {
  const { db } = context

  async function view(entry: PageEntry): Promise<PageView> {
    const { page, may } = entry
    const [content, revision, licenses] = await Promise.all([
      readContent(db, page.contentId), findRevision(db, page.id, page.revision),
      db.selectDistinct({ license: pageContents.license, current: eq(pageContents.id, page.contentId).mapWith(Boolean) }).from(pageContents).where(eq(pageContents.pageId, page.id)),
    ])
    return {
      ...refOf(page), title: content.title, tags: content.tags, document: content.document,
      revision: page.revision, changedAt: page.changedAt, changedBy: authorOf(revision!.author),
      licenses: [...new Set(licenses.sort((a, b) => Number(b.current) - Number(a.current)).map(({ license }) => license))],
      can: {
        edit: may('edit'), rename: may('rename'), delete: may('delete'), upload: may('upload'), moderate: may('moderate'), manage: may('manage'),
      },
    }
  }

  return {
    /** What someone finds at an address. */
    async find(actor: Actor | null, wikiId: string, address: PageName): Promise<Found> {
      const entry = await findEntry(db, actor, wikiId)
      requireOpen(entry)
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
      requireOpen(entry)
      await mayCreate(db, actor, entry, address)
      const person = requireVerified(actor)
      const content = checkContent(input)
      const summary = checkSummary(input.summary)
      await countChange(context, person, entry)

      return changeAs(person, wikiId, async (tx) => {
        const entry = await findEntry(tx, actor, wikiId)
        requireOpen(entry)
        await mayCreate(tx, actor, entry, address)
        const page = await insertPage(context, tx, wikiId, address, person, content, summary)
        if (page) {
          await claimAddress(tx, entry, address, page.id)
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
    async save(actor: Actor | null, pageId: string, input: PageInput & { base: number }): Promise<{ page: PageRef; revision: number; merged: boolean; changed: boolean }> {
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
        const saved = await changeAs(person, entry.wiki.id, async (tx) => {
          const { page: locked } = await enterPage(tx, actor, pageId, 'edit', { lock: true })
          if (locked.revision !== page.revision) return null
          if (same(result.content, current)) return { page: refOf(locked), revision: page.revision, merged: false, changed: false }
          const contentId = await addContent(tx, pageId, result.content)
          return { page: refOf(locked), revision: await revise(context, tx, person, locked, { kind: 'edit', summary, contentId }), merged: result.merged, changed: true }
        })
        if (saved) return saved
      }
      throw new Problem('busy', 'Other people are saving this page right now. Try again in a moment.')
    },

    /**
     * Gives a page another address. If its new category lets other people read it, the change is refused until `viewers`
     * names the role that reading needs from then on.
     */
    async rename(actor: Actor | null, pageId: string, input: { to: PageName; keepRedirect: boolean; summary: string; viewers?: Role }): Promise<void> {
      const summary = checkSummary(input.summary)
      const { page: before, ...entry } = await enterPage(db, actor, pageId, 'rename')
      const person = requireVerified(actor)
      if (sameAddress(before, input.to)) return
      await countChange(context, person, entry)
      await takeAddress(person, before.wikiId, input.to, async (tx) => {
        const entry = await enterPage(tx, actor, pageId, 'rename', { lock: true })
        const { page } = entry
        if (sameAddress(page, input.to)) return
        if (page.category !== input.to.category) await mayMove(tx, actor, entry, input.to, input.viewers)
        await revise(context, tx, person, page, { kind: 'rename', summary, address: input.to })
        await claimAddress(tx, entry, input.to, pageId)
        if (!input.keepRedirect) return
        await tx.insert(redirects).values({ wikiId: page.wikiId, category: page.category, name: page.name, pageId })
          .onConflictDoUpdate({ target: [redirects.wikiId, redirects.category, redirects.name], set: { pageId } })
      })
    },

    async oldAddresses(actor: Actor | null, pageId: string): Promise<PageName[]> {
      await enterPage(db, actor, pageId, 'rename')
      return db.select({ category: redirects.category, name: redirects.name }).from(redirects).where(eq(redirects.pageId, pageId))
        .orderBy(asc(redirects.category), asc(redirects.name))
    },

    async removeOldAddress(actor: Actor | null, pageId: string, address: PageName): Promise<void> {
      const { wiki } = await enterPage(db, actor, pageId, 'rename')
      await changeAs(requireVerified(actor), wiki.id, async (tx) => {
        await enterPage(tx, actor, pageId, 'rename')
        await tx.delete(redirects).where(and(redirectIs(wiki.id, address), eq(redirects.pageId, pageId)))
      })
    },

    async delete(actor: Actor | null, pageId: string, reason: string): Promise<void> {
      const summary = checkSummary(reason)
      const entry = await enterPage(db, actor, pageId, 'delete')
      const person = requireVerified(actor)
      await countChange(context, person, entry)
      await changeAs(person, entry.wiki.id, async (tx) => {
        const { page } = await enterPage(tx, actor, pageId, 'delete', { lock: true })
        await revise(context, tx, person, page, { kind: 'delete', summary, deletedAt: context.now() })
      })
    },

    /** Deleted pages that someone may bring back, the latest first. */
    async deleted(actor: Actor | null, wikiId: string): Promise<(PageEntryInList & { deletedAt: Date })[]> {
      const entry = await enter(db, actor, wikiId, 'view')
      const rows = await db.select({ id: pages.id, category: pages.category, name: pages.name, title: pageContents.title, deletedAt: pages.deletedAt }).from(pages)
        .innerJoin(pageContents, eq(pageContents.id, pages.contentId)).leftJoin(categories, categoryOfPage)
        .where(and(eq(pages.wikiId, wikiId), isNotNull(pages.deletedAt), pagesOpenFor(entry, 'delete')))
        .orderBy(desc(pages.deletedAt)).limit(500)
      return rows.map((row) => ({ ...row, deletedAt: row.deletedAt! }))
    },

    /** A deleted page, for the screens that bring it back or remove it. */
    async findDeleted(actor: Actor | null, pageId: string): Promise<PageEntryInList & { revisions: number; images: number; mayRemove: boolean }> {
      const { page, role } = await enterPage(db, actor, pageId, 'delete', { deleted: true })
      if (!page.deletedAt) throw noPage()
      const [images] = await db.select({ number: count() }).from(files).where(eq(files.pageId, pageId))
      return { ...refOf(page), title: (await readContent(db, page.contentId)).title, revisions: page.revision, images: images!.number, mayRemove: role === 'owner' }
    },

    /** Brings a deleted page back, at another address if its own was taken. `viewers` is the same as for renaming. */
    async undelete(actor: Actor | null, pageId: string, to?: PageName, viewers?: Role): Promise<PageRef> {
      const entry = await enterPage(db, actor, pageId, 'delete', { deleted: true })
      const person = requireVerified(actor)
      const address = to ?? entry.page
      if (!entry.page.deletedAt) return refOf(entry.page)
      await countChange(context, person, entry)
      return takeAddress(person, entry.wiki.id, address, async (tx) => {
        const entry = await enterPage(tx, actor, pageId, 'delete', { lock: true, deleted: true })
        const { page } = entry
        if (!page.deletedAt) return refOf(page)
        if (page.category !== address.category) await mayMove(tx, actor, entry, address, viewers)
        await revise(context, tx, person, page, { kind: 'undelete', summary: '', address, deletedAt: null })
        await claimAddress(tx, entry, address, pageId)
        return { id: pageId, category: address.category, name: address.name }
      })
    },

    /** Removes a deleted page with its whole history and its images. Nothing brings it back. */
    async removeForever(actor: Actor | null, pageId: string): Promise<void> {
      await db.transaction(async (tx) => {
        const { page, ...entry } = await enterPage(tx, actor, pageId, 'view', { lock: true, deleted: true })
        if (entry.role !== 'owner') refuse(actor, entry)
        if (!page.deletedAt) throw new Problem('not-deleted', 'Only deleted pages can be removed forever.')
        const { title } = await readContent(tx, page.contentId)
        await discardFiles(context, tx, eq(files.pageId, pageId))
        await tx.delete(pages).where(eq(pages.id, pageId))
        await writeLog(tx, { wikiId: page.wikiId, actor: actor!, action: 'remove-page', details: { page: formatPageName(page), title, revisions: page.revision }, at: context.now() })
      })
    },

    /** Who may do what with a page, by its own rules, its category's and the wiki's. */
    async access(actor: Actor | null, pageId: string): Promise<{ page: Overrides; category: Overrides; wiki: Permissions }> {
      const { page, category, wiki } = await enterPage(db, actor, pageId, 'manage')
      return { page: page.overrides, category, wiki: wiki.permissions }
    },

    /** `before` are the rules the person saw, so that nobody's change is overwritten unseen. */
    async setAccess(actor: Actor | null, pageId: string, before: Overrides, after: unknown): Promise<void> {
      await db.transaction(async (tx) => {
        const { page, role } = await enterPage(tx, actor, pageId, 'manage', { lock: true })
        const overrides = checkAccess(role, page.overrides, before, after)
        if (!overrides) return
        await tx.update(pages).set({ overrides }).where(eq(pages.id, pageId))
        await writeLog(tx, {
          wikiId: page.wikiId, actor: actor!, action: 'page-access', at: context.now(),
          details: { page: formatPageName(page), pageId, before: page.overrides, after: overrides },
        })
      })
    },

    async categoryAccess(actor: Actor | null, wikiId: string, category: string): Promise<{ category: Overrides; wiki: Permissions }> {
      const { wiki } = await enter(db, actor, wikiId, 'manage')
      return { category: await categoryOverrides(db, wikiId, category), wiki: wiki.permissions }
    },

    async setCategoryAccess(actor: Actor | null, wikiId: string, category: string, before: Overrides, after: unknown): Promise<void> {
      if (!category || parseCategory(category) !== category) throw invalid('category', 'Choose a category.')
      await db.transaction(async (tx) => {
        const { role } = await enter(tx, actor, wikiId, 'manage', { lock: true })
        const current = await categoryOverrides(tx, wikiId, category)
        const overrides = checkAccess(role, current, before, after)
        if (!overrides) return
        if (Object.keys(overrides).length === 0) await tx.delete(categories).where(and(eq(categories.wikiId, wikiId), eq(categories.name, category)))
        else await tx.insert(categories).values({ wikiId, name: category, overrides }).onConflictDoUpdate({ target: [categories.wikiId, categories.name], set: { overrides } })
        await writeLog(tx, { wikiId, actor: actor!, action: 'category-access', details: { category, before: current, after: overrides }, at: context.now() })
      })
    },

    /** Which of these pages someone can open, including by a former address. */
    async existing(actor: Actor | null, wikiId: string, addresses: PageName[]): Promise<Set<string>> {
      if (addresses.length === 0) return new Set()
      const entry = await findEntry(db, actor, wikiId)
      if (!isOpen(entry)) return new Set()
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

    /** Pages with a text in their title or address, for someone who writes a link. */
    async suggest(actor: Actor | null, wikiId: string, text: string): Promise<(PageName & { title: string })[]> {
      const { accountId } = requireVerified(actor)
      const wanted = text.normalize('NFC').trim().slice(0, 200)
      if (wanted === '' || !wanted.isWellFormed() || wanted.includes('\0')) return []
      await countAttempt(context, { key: `suggest:${accountId}`, count: 300, period: 60_000 })
      const entry = await enter(db, actor, wikiId, 'view')
      const pattern = wanted.replace(/[\\%_]/g, '\\$&')
      const address = sql`case when ${pages.category} = '' then ${pages.name} else ${pages.category} || ':' || ${pages.name} end`
      const like = (pattern: string) => sql`(${pageContents.title} ilike ${pattern} or ${address} ilike ${pattern})`
      return db.select({ category: pages.category, name: pages.name, title: pageContents.title }).from(pages)
        .innerJoin(pageContents, eq(pageContents.id, pages.contentId)).leftJoin(categories, categoryOfPage)
        .where(and(eq(pages.wikiId, wikiId), visiblePages(entry), like(`%${pattern}%`)))
        .orderBy(sql`${like(`${pattern}%`)} desc`, sql`char_length(${pageContents.title})`, asc(pages.category), asc(pages.name)).limit(10)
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

  async function mayCreate(queries: Queries, actor: Actor | null, entry: Entry, { category }: PageName): Promise<void> {
    const { role, wiki } = entry
    if (!can(role, 'create', wiki.permissions, await categoryOverrides(queries, wiki.id, category))) refuse(actor, entry)
  }

  async function mayMove(queries: Queries, actor: Actor | null, entry: PageEntry, to: PageName, viewers?: Role): Promise<void> {
    await mayCreate(queries, actor, entry, to)
    const { page, wiki, category } = entry
    const readers = (rules: Overrides) => page.overrides.view ?? rules.view ?? wiki.permissions.view
    const [before, after] = [readers(category), readers(await categoryOverrides(queries, wiki.id, to.category))]
    if (before === after || viewers === after) return
    throw new Problem('viewers-change', 'Other people can read the page in this category. Check that this is what you want.', { field: 'viewers', details: { before, after } })
  }

  /** Runs a change that cannot overlap with someone blocking the person or reverting their work. */
  function changeAs<Result>({ accountId }: Actor, wikiId: string, change: (tx: Queries) => Promise<Result>): Promise<Result> {
    return db.transaction(async (tx) => {
      await holdPerson(tx, wikiId, accountId, 'change')
      return change(tx)
    })
  }

  /** Runs a change that gives a page an address. If another page has it, the problem says so. */
  async function takeAddress<Result>(actor: Actor, wikiId: string, address: PageName, change: (tx: Queries) => Promise<Result>): Promise<Result> {
    try {
      return await changeAs(actor, wikiId, change)
    } catch (error) {
      if (violatedConstraint(error) !== 'pages_address') throw error
      const other = await pageAt(db, await findEntry(db, actor, wikiId), address)
      throw pageExists(other?.may('view') ?? false)
    }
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

const sameAddress = (one: PageName, other: PageName) => one.category === other.category && one.name === other.name

/** Checks new rules for a page or category. Returns null if they change nothing. */
function checkAccess(role: Role, current: Overrides, before: Overrides, after: unknown): Overrides | null {
  const overrides = checkOverrides(after)
  if (fingerprint(before) !== fingerprint(current)) {
    throw new Problem('settings-changed', 'Someone else changed these permissions in the meantime.', { details: { current } })
  }
  if (fingerprint(overrides) === fingerprint(current)) return null
  for (const [action, needed] of Object.entries(overrides) as [keyof Overrides, Role][]) {
    if (current[action] !== needed && role !== 'owner' && ROLES.indexOf(needed) > ROLES.indexOf(role)) {
      throw invalid(action, 'You cannot ask for a higher role than your own.')
    }
  }
  return overrides
}

const plain = ({ title, tags, document }: Content): Content => ({ title, tags, document })
export const same = (one: Content, other: Content) => fingerprint(plain(one)) === fingerprint(plain(other))
