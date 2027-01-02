import { readFileSync } from 'node:fs'
import { type Queries, schema } from '@wikistead/db'
import { coreRegistry, openRegistry, type PageDocument } from '@wikistead/document'
import { namesIn } from '@wikistead/elements'
import { parseMarkup, type ParseResult, serializeMarkup } from '@wikistead/markup'
import { and, asc, count, desc, eq, gt, inArray, isNotNull, or, sql } from 'drizzle-orm'
import { enter, findEntry, isOpen, refuse, requireOpen, requireVerified, writeLog } from './access.ts'
import {
  applyCreate, applyEdit, applyRename, applyUndelete, changeAs, conflict, insertPage, join, mayCreate, mayMove, pageAt, pageExists, redirectAt, redirectIs, requireUnused, same,
  sameAddress, takeAddress,
} from './apply.ts'
import { checkContent, checkSummary } from './content.ts'
import { type Actor, type Context, MINUTE } from './context.ts'
import { describeElements, settleElements } from './elements.ts'
import { discardFiles } from './file-removal.ts'
import type { Heavy } from './heavy.ts'
import {
  categoryOfPage, categoryOverrides, enterPage, noPage, type PageEntry, type PageRow, pagesOpenFor, visiblePages,
} from './page-access.ts'
import { formatPageName, type PageName, parseCategory } from './page-names.ts'
import { can, checkOverrides, type Overrides, type Permissions, type Role, ROLES } from './permissions.ts'
import { invalid, Problem } from './problem.ts'
import { countAttempt } from './rate-limits.ts'
import { type Author, authorOf, countChange, findRevision, readContent, revise } from './revise.ts'
import { type Content, fingerprint } from './versions.ts'
import { requireStanding, waits } from './standing.ts'
import { type Look, chooseLook, saveCategory, settleTheme } from './themes.ts'
import { contentOf, describeOwn, discardChanges, dropEdit, dropPage, dropRename, type OwnChange, ownChanges, ownPage, type Seen, submitEdit, submitPage, submitRename, type WaitingPage } from './waiting.ts'
import type { License } from './wikis.ts'

const { categories, files, pageContents, pages, redirects, waitingChanges } = schema

export interface PageRef extends PageName {
  id: string
}

export interface PageView extends PageRef, Content {
  revision: number
  changedAt: Date
  changedBy: Author
  /** The license of this text, then those of earlier versions it may contain parts of. */
  licenses: License[]
  /** The person's own changes to this page that wait for a moderator. */
  waiting: OwnChange[]
  /** Whether title, tags and text are those of the person's waiting edit. */
  shown: 'published' | 'waiting'
  /** The theme chosen for this page alone. */
  theme: string | null
  look: Look
  can: Record<'edit' | 'rename' | 'delete' | 'upload' | 'moderate' | 'manage', boolean>
}

export type Found =
  | { kind: 'page'; page: PageView }
  /** A new page that only its author can see here. */
  | { kind: 'waiting'; change: WaitingPage }
  | { kind: 'redirect'; to: PageName }
  | { kind: 'missing'; mayCreate: boolean }

export type PageInput = Content & { summary: string }
export interface PageEntryInList extends PageRef {
  title: string
}

export const LIST_SIZE = 50
const RETRIES = 10

const refOf = ({ id, category, name }: PageRow): PageRef => ({ id, category, name })

const starter = ([['home', 'Welcome'], ['guide', 'How to write here']] as const).map(([name, title]) => {
  const result = parseMarkup(readFileSync(new URL(`./starter/${name}.md`, import.meta.url), 'utf8'), coreRegistry)
  if (!result.ok) throw new Error(`The page ${name} for new wikis has a mistake in line ${result.problems[0]!.line}.`)
  return { name, content: { title, tags: [], theme: null, document: result.document } }
})

/** Gives a new wiki its first pages. */
export async function addStarterPages(context: Context, queries: Queries, wikiId: string, actor: Actor): Promise<void> {
  for (const { name, content } of starter) await insertPage(context, queries, wikiId, { category: '', name }, { author: actor }, content, '')
}

export function createPages(context: Context, heavy: Heavy) {
  const { db } = context

  async function view(entry: PageEntry, actor: Actor | null, published = false): Promise<PageView> {
    const { page, may } = entry
    const own = actor ? await ownChanges(db, page.id, actor.accountId) : []
    const edit = published ? undefined : own.find(({ kind }) => kind === 'edit')
    const [current, revision, licenses] = await Promise.all([
      readContent(db, page.contentId), findRevision(db, page.id, page.revision),
      db.selectDistinct({ license: pageContents.license, current: eq(pageContents.id, page.contentId).mapWith(Boolean) }).from(pageContents).where(eq(pageContents.pageId, page.id)),
    ])
    const content = edit ? contentOf(edit) : current
    const { look, theme } = await chooseLook(db, entry, { category: page.category, theme: content.theme })
    return {
      ...refOf(page), waiting: own.map(describeOwn), shown: edit ? 'waiting' : 'published', title: content.title, tags: content.tags, document: content.document, look, theme,
      revision: page.revision, changedAt: page.changedAt, changedBy: authorOf(revision!.author),
      licenses: [...new Set(licenses.sort((a, b) => Number(b.current) - Number(a.current)).map(({ license }) => license))],
      can: {
        edit: may('edit'), rename: may('rename'), delete: may('delete'), upload: may('upload'), moderate: may('moderate'), manage: may('manage'),
      },
    }
  }

  /** The elements that are on a page already, also in what this person has waiting. */
  async function namesBefore({ accountId }: Actor, { wikiId, pageId, own }: { wikiId: string; pageId?: string; own?: Seen }): Promise<string[]> {
    const [waiting, [page]] = await Promise.all([
      db.select({ content: waitingChanges.content }).from(waitingChanges).where(and(
        eq(waitingChanges.wikiId, wikiId), eq(waitingChanges.authorId, accountId), or(pageId ? eq(waitingChanges.pageId, pageId) : undefined, own ? eq(waitingChanges.id, own.id) : undefined) ?? sql`false`,
      )),
      pageId ? db.select({ document: pageContents.document }).from(pages).innerJoin(pageContents, eq(pageContents.id, pages.contentId)).where(and(eq(pages.id, pageId), eq(pages.wikiId, wikiId))) : [],
    ])
    return [...waiting.flatMap(({ content }) => ((content as Content | null)?.document ? namesIn((content as Content).document) : [])), ...(page ? namesIn(page.document as PageDocument) : [])]
  }

  /** Refuses whoever may see neither the wiki nor the page that they are changing. */
  async function enterAny(actor: Actor | null, wikiId: string, pageId?: string): Promise<void> {
    if (pageId) await enterPage(db, actor, pageId, 'view')
    else await enter(db, actor, wikiId, 'view')
  }

  return {
    /** What someone finds at an address. An author sees their waiting text, unless they ask for what is `published`. */
    async find(actor: Actor | null, wikiId: string, address: PageName, { published }: { published?: boolean } = {}): Promise<Found> {
      const entry = await findEntry(db, actor, wikiId)
      requireOpen(entry)
      const found = await pageAt(db, entry, address)
      if (found?.may('view')) return { kind: 'page', page: await view(found, actor, published) }
      const old = found ? null : await redirectAt(db, entry, address)
      if (old?.may('view')) return { kind: 'redirect', to: { category: old.page.category, name: old.page.name } }
      // Whoever may not read the wiki gets the same notice as everywhere else on it.
      if (!can(entry.role, 'view', entry.wiki.permissions)) await enter(db, actor, wikiId, 'view')
      const overrides = await categoryOverrides(db, wikiId, address.category)
      const own = actor && can(entry.role, 'view', entry.wiki.permissions, overrides) ? await ownPage(db, wikiId, actor.accountId, address) : null
      if (own) return { kind: 'waiting', change: own }
      return { kind: 'missing', mayCreate: can(entry.role, 'create', entry.wiki.permissions, overrides) }
    },

    /**
     * Adds a page. If it has to wait for a moderator, `id` is that of the waiting change. `own` names the waiting page
     * that the person goes on with.
     */
    async create(actor: Actor | null, wikiId: string, address: PageName, input: PageInput & { own?: Seen }): Promise<PageRef & { waiting: boolean }> {
      const entry = await findEntry(db, actor, wikiId)
      requireOpen(entry)
      await mayCreate(db, actor, entry, address)
      const person = requireVerified(actor)
      const content = await settleTheme(db, entry, checkContent(input), null)
      await settleElements(db, wikiId, content.document, await namesBefore(person, { wikiId, own: input.own }))
      const summary = checkSummary(input.summary)
      await countChange(context, person, entry)

      return changeAs(context, person, wikiId, async (tx) => {
        const entry = await findEntry(tx, actor, wikiId)
        requireOpen(entry)
        await mayCreate(tx, actor, entry, address)
        if (await waits(tx, entry, person.accountId)) {
          const existing = await pageAt(tx, entry, address)
          if (existing) throw pageExists(existing.may('view'))
          await requireUnused(tx, entry, address, null)
          return { id: await submitPage(context, tx, wikiId, person.accountId, address, content, summary, input.own), ...address, waiting: true }
        }
        const page = await applyCreate(context, tx, entry, address, { author: person }, content, summary)
        if (page) {
          await dropPage(tx, wikiId, person.accountId, input.own)
          return { ...refOf(page), waiting: false }
        }
        const existing = await pageAt(tx, entry, address)
        const first = existing?.page.revision === 1 ? await findRevision(tx, existing.page.id, 1) : null
        // Someone who presses the button twice has made one page.
        const again = first?.revision.authorId === person.accountId
          && context.now().getTime() - first.revision.createdAt.getTime() < MINUTE && same(first.content, content)
        if (again) return { ...refOf(existing!.page), waiting: false }
        throw pageExists(existing?.may('view') ?? false)
      })
    },

    /**
     * Saves a page. `base` is the revision the person started from. Changes made by others since then are kept. `own`
     * names the waiting edit that the person goes on with.
     */
    async save(actor: Actor | null, pageId: string, input: PageInput & { base: number; own?: Seen }): Promise<{ page: PageRef; revision: number; merged: boolean; changed: boolean; waiting: boolean }> {
      const entry = await enterPage(db, actor, pageId, 'edit')
      const person = requireVerified(actor)
      const sent = checkContent(input)
      const summary = checkSummary(input.summary)
      const base = await findRevision(db, pageId, input.base)
      if (!base) throw new Problem('invalid', 'This form is out of date. Reload the page and try again.')
      const mine = await settleTheme(db, entry, sent, base.content.theme)
      await settleElements(db, entry.wiki.id, mine.document, [...namesIn(base.content.document), ...await namesBefore(person, { wikiId: entry.wiki.id, pageId })])
      await countChange(context, person, entry)

      // Merging can take a while, so the page is locked only afterwards. If it changed again meanwhile, start over.
      for (let attempt = 0; attempt < RETRIES; attempt++) {
        const now = await enterPage(db, actor, pageId, 'edit')
        const { page } = now
        const current = await readContent(db, page.contentId)
        const { merged, result } = await join(heavy, base.content, mine, current)
        if (!result.ok) throw await conflict(db, now, result)
        const saved = await changeAs(context, person, entry.wiki.id, async (tx) => {
          const { page: locked, ...entry } = await enterPage(tx, actor, pageId, 'edit', { lock: true })
          if (locked.revision !== page.revision) return null
          const unchanged = same(result.content, current)
          if (!unchanged && await waits(tx, entry, person.accountId)) {
            await submitEdit(context, tx, locked, person.accountId, result.content, summary, input.own)
            return { page: refOf(locked), revision: page.revision, merged, changed: true, waiting: true }
          }
          await dropEdit(tx, pageId, person.accountId, input.own)
          if (unchanged) return { page: refOf(locked), revision: page.revision, merged: false, changed: false, waiting: false }
          return { page: refOf(locked), revision: await applyEdit(context, tx, locked, { author: person }, result.content, summary), merged, changed: true, waiting: false }
        })
        if (saved) return saved
      }
      throw new Problem('busy', 'Other people are saving this page right now. Try again in a moment.')
    },

    /**
     * Gives a page another address. If its new category lets other people read it, the change is refused until `viewers`
     * names the role that reading needs from then on.
     */
    async rename(actor: Actor | null, pageId: string, input: { to: PageName; keepRedirect: boolean; summary: string; viewers?: Role }): Promise<{ waiting: boolean }> {
      const summary = checkSummary(input.summary)
      const { page: before, ...entry } = await enterPage(db, actor, pageId, 'rename')
      const person = requireVerified(actor)
      if (sameAddress(before, input.to)) {
        await dropRename(db, pageId, person.accountId)
        return { waiting: false }
      }
      await countChange(context, person, entry)
      return takeAddress(context, person, person, before.wikiId, input.to, async (tx) => {
        const entry = await enterPage(tx, actor, pageId, 'rename', { lock: true })
        const { page } = entry
        if (sameAddress(page, input.to)) return { waiting: false }
        await mayMove(tx, actor, entry, input.to, input.viewers)
        if (await waits(tx, entry, person.accountId)) {
          const existing = await pageAt(tx, entry, input.to)
          if (existing) throw pageExists(existing.may('view'))
          await requireUnused(tx, entry, input.to, pageId)
          await submitRename(context, tx, page, person.accountId, { ...input, summary })
          return { waiting: true }
        }
        await dropRename(tx, pageId, person.accountId)
        await applyRename(context, tx, entry, { author: person }, { ...input, summary })
        return { waiting: false }
      })
    },

    async oldAddresses(actor: Actor | null, pageId: string): Promise<PageName[]> {
      await enterPage(db, actor, pageId, 'rename')
      return db.select({ category: redirects.category, name: redirects.name }).from(redirects).where(eq(redirects.pageId, pageId))
        .orderBy(asc(redirects.category), asc(redirects.name))
    },

    async removeOldAddress(actor: Actor | null, pageId: string, address: PageName): Promise<void> {
      const { wiki } = await enterPage(db, actor, pageId, 'rename')
      const person = requireVerified(actor)
      await changeAs(context, person, wiki.id, async (tx) => {
        await requireStanding(tx, await enterPage(tx, actor, pageId, 'rename'), person.accountId)
        const { page } = await enterPage(tx, actor, pageId, 'rename')
        const removed = await tx.delete(redirects).where(and(redirectIs(wiki.id, address), eq(redirects.pageId, pageId))).returning()
        // Reverting cannot bring it back, so moderators have to be able to find out.
        if (removed.length > 0) await writeLog(tx, { wikiId: wiki.id, actor: person, action: 'old-address-removed', details: { page: formatPageName(page), pageId, address: formatPageName(address) }, at: context.now() })
      })
    },

    async delete(actor: Actor | null, pageId: string, reason: string): Promise<void> {
      const summary = checkSummary(reason)
      const entry = await enterPage(db, actor, pageId, 'delete')
      const person = requireVerified(actor)
      await countChange(context, person, entry)
      await changeAs(context, person, entry.wiki.id, async (tx) => {
        const { page, ...entry } = await enterPage(tx, actor, pageId, 'delete', { lock: true })
        await requireStanding(tx, entry, person.accountId)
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
      return takeAddress(context, person, person, entry.wiki.id, address, async (tx) => {
        const entry = await enterPage(tx, actor, pageId, 'delete', { lock: true, deleted: true })
        const { page } = entry
        if (!page.deletedAt) return refOf(page)
        await requireStanding(tx, entry, person.accountId)
        await mayMove(tx, actor, entry, address, viewers)
        await applyUndelete(context, tx, entry, person, address)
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
        await discardChanges(context, tx, or(eq(waitingChanges.pageId, pageId), inArray(waitingChanges.fileId, tx.select({ id: files.id }).from(files).where(eq(files.pageId, pageId))))!)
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
        await saveCategory(tx, wikiId, category, { overrides })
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
      const own = actor ? (await ownChanges(db, pageId, actor.accountId)).find(({ kind }) => kind === 'edit') : undefined
      return serializeMarkup((own ? contentOf(own) : await readContent(db, page.contentId)).document, openRegistry)
    },

    /**
     * Reads markup. Problems in the text are part of the result. `pageId` or `own` name what the person is changing, which
     * can keep elements that the wiki no longer has.
     */
    async parse(actor: Actor | null, wikiId: string, markup: string, { pageId, own }: { pageId?: string; own?: Seen } = {}): Promise<ParseResult> {
      const person = requireVerified(actor)
      await countAttempt(context, { key: `parse:${person.accountId}`, count: 60, period: MINUTE })
      // Everyone who can come this far can also see which elements there are.
      const named = [...new Set(Array.from(markup.matchAll(/^[ \t>*+\-\d.]*:{2,}(?:own-)?([a-z][a-z0-9-]*)/gm), (match) => match[1]!))]
      if (named.length === 0) return heavy.parse(markup)
      await enterAny(actor, wikiId, pageId)
      const [elements, kept] = await Promise.all([describeElements(db, wikiId, named), namesBefore(person, { wikiId, pageId, own })])
      return heavy.parse(markup, { elements, kept })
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
}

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
