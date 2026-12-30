import { schema } from '@wikistead/db'
import { and, type Column, desc, eq, isNull, lt, or, type SQL, sql } from 'drizzle-orm'
import { enter, requireVerified, writeLog } from './access.ts'
import { checkSummary } from './content.ts'
import type { Actor, Context } from './context.ts'
import type { Heavy } from './heavy.ts'
import { checkLine } from './names.ts'
import { categoryOfPage, enterPage, pagesOpenFor } from './page-access.ts'
import { formatPageName, type PageName } from './page-names.ts'
import type { PageEntryInList } from './pages.ts'
import { can } from './permissions.ts'
import { Problem } from './problem.ts'
import { type Author, authorColumns, authorOf, countChange, findRevision, revise, type RevisionKind } from './revise.ts'
import type { Comparison, Content } from './versions.ts'

const { accounts, categories, pageContents, pages, revisions } = schema

const PART = 50

export interface RevisionView {
  id: string
  number: number
  kind: RevisionKind
  /** Null if it is hidden together with the summary. */
  address: PageName | null
  author: Author
  summary: string | null
  at: Date
  contentHidden: boolean
  summaryHidden: boolean
  restoredFrom: number | null
}

export interface PageChange extends RevisionView {
  page: PageEntryInList
}

const columns = { revision: revisions, author: authorColumns, hiddenAt: pageContents.hiddenAt }

function show(row: { revision: typeof revisions.$inferSelect; author: { name: string }; hiddenAt: Date | null }, moderates: boolean): RevisionView {
  const { id, number, kind, category, name, summary, summaryHiddenAt, restoredFrom, createdAt } = row.revision
  const visible = summaryHiddenAt === null || moderates
  return {
    id, number, kind, restoredFrom, at: createdAt, author: authorOf(row.author),
    address: visible ? { category, name } : null, summary: visible ? summary : null,
    contentHidden: row.hiddenAt !== null, summaryHidden: summaryHiddenAt !== null,
  }
}

const CURSOR = /^(\d{1,15})_([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/
export const cursorOf = (at: Date, id: string) => `${at.getTime()}_${id}`
/** The condition that something is older than the last entry of the part before. */
export function olderThan(at: Column, id: Column, cursor: string | undefined): SQL | undefined {
  const [, time, last] = CURSOR.exec(cursor ?? '') ?? []
  return last ? sql`(${at}, ${id}) < (${new Date(Number(time)).toISOString()}::timestamptz, ${last}::uuid)` : undefined
}

export function createHistory(context: Context, heavy: Heavy) {
  const { db } = context

  /** A revision with its content, if this person may read it. */
  async function open(actor: Actor | null, pageId: string, number: number) {
    const entry = await enterPage(db, actor, pageId, 'view', { deleted: true })
    const found = await findRevision(db, pageId, number)
    if (!found) throw new Problem('no-revision', 'This page has no such version.')
    if (found.content.hidden && !entry.may('moderate')) throw new Problem('hidden', 'A moderator hid this version.')
    return { entry, found }
  }

  return {
    async list(actor: Actor | null, pageId: string, before?: number): Promise<{ revisions: RevisionView[]; more: boolean }> {
      const { may } = await enterPage(db, actor, pageId, 'view', { deleted: true })
      const rows = await db.select(columns).from(revisions)
        .innerJoin(accounts, eq(accounts.id, revisions.authorId))
        .innerJoin(pageContents, eq(pageContents.id, revisions.contentId))
        .where(and(eq(revisions.pageId, pageId), before ? lt(revisions.number, before) : undefined))
        .orderBy(desc(revisions.number)).limit(PART + 1)
      return { revisions: rows.slice(0, PART).map((row) => show(row, may('moderate'))), more: rows.length > PART }
    },

    async read(actor: Actor | null, pageId: string, number: number): Promise<RevisionView & Content> {
      const { entry, found } = await open(actor, pageId, number)
      const { title, tags, document, hidden } = found.content
      return { ...show({ ...found, hiddenAt: hidden ? new Date() : null }, entry.may('moderate')), title, tags, document }
    },

    async compare(actor: Actor | null, pageId: string, from: number, to: number): Promise<Comparison> {
      const [before, after] = [await open(actor, pageId, from), await open(actor, pageId, to)]
      return heavy.compare(before.found.content, after.found.content)
    },

    /** Brings an old version back as a new revision. `base` is the revision the person saw as the current one. */
    async restore(actor: Actor | null, pageId: string, number: number, input: { summary: string; base: number }): Promise<{ revision: number }> {
      const summary = checkSummary(input.summary)
      const entry = await enterPage(db, actor, pageId, 'edit')
      const person = requireVerified(actor)
      await countChange(context, person, entry)
      return db.transaction(async (tx) => {
        const { page } = await enterPage(tx, actor, pageId, 'edit', { lock: true })
        const found = await findRevision(tx, pageId, number)
        if (!found) throw new Problem('no-revision', 'This page has no such version.')
        if (found.content.hidden) throw new Problem('hidden', 'This version is hidden. A moderator has to show it again before it can be restored.')
        if (input.base !== page.revision) throw new Problem('conflict', 'Someone else changed this page in the meantime. Look at the newest version first.')
        if (found.content.id === page.contentId) return { revision: page.revision }
        return { revision: await revise(context, tx, person, page, { kind: 'restore', summary, contentId: found.content.id, restoredFrom: number }) }
      })
    },

    /** Hides or shows the content and the summary of a revision. Hidden content is hidden in every revision that shares it. */
    async hide(actor: Actor | null, pageId: string, number: number, input: { content: boolean; summary: boolean; reason: string }): Promise<void> {
      await db.transaction(async (tx) => {
        const { page, wiki } = await enterPage(tx, actor, pageId, 'moderate', { lock: true, deleted: true })
        const reason = checkLine('reason', input.reason, { min: 1, max: 300 })
        const found = await findRevision(tx, pageId, number)
        if (!found) throw new Problem('no-revision', 'This page has no such version.')
        const { revision, content } = found
        if (input.content && !content.hidden && content.id === page.contentId) {
          throw new Problem('current-revision', 'This is what the page says now. Edit it or restore another version first, then hide this one.')
        }
        const now = context.now()
        const changes: Record<string, unknown> = {}
        if (input.content !== content.hidden) {
          await tx.update(pageContents).set({ hiddenAt: input.content ? now : null }).where(eq(pageContents.id, content.id))
          changes.content = [content.hidden, input.content]
        }
        const wasHidden = revision.summaryHiddenAt !== null
        if (input.summary !== wasHidden) {
          await tx.update(revisions).set({ summaryHiddenAt: input.summary ? now : null }).where(eq(revisions.id, revision.id))
          changes.summary = [wasHidden, input.summary]
        }
        if (Object.keys(changes).length === 0) return
        await writeLog(tx, { wikiId: wiki.id, actor: actor!, action: 'hide-revision', details: { page: formatPageName(page), pageId, number, ...changes, reason }, at: now })
      })
    },

    /** Everything that happened on a wiki lately, as far as someone may see the pages concerned. */
    async changes(actor: Actor | null, wikiId: string, filter: { person?: string; category?: string; before?: string }): Promise<{ changes: PageChange[]; next: string | null }> {
      const entry = await enter(db, actor, wikiId, 'view')
      const rows = await db.select({
        ...columns, page: { id: pages.id, category: pages.category, name: pages.name }, contentId: pages.contentId,
      }).from(revisions)
        .innerJoin(accounts, eq(accounts.id, revisions.authorId))
        .innerJoin(pageContents, eq(pageContents.id, revisions.contentId))
        .innerJoin(pages, eq(pages.id, revisions.pageId))
        .leftJoin(categories, categoryOfPage)
        .where(and(
          eq(revisions.wikiId, wikiId), pagesOpenFor(entry), or(isNull(pages.deletedAt), pagesOpenFor(entry, 'delete')),
          filter.person ? eq(accounts.username, filter.person.trim().toLowerCase()) : undefined,
          filter.category === undefined ? undefined : eq(pages.category, filter.category),
          olderThan(revisions.createdAt, revisions.id, filter.before),
        ))
        .orderBy(desc(revisions.createdAt), desc(revisions.id)).limit(PART + 1)
      const shown = rows.slice(0, PART)
      const titles = new Map((await db.select({ id: pageContents.id, title: pageContents.title }).from(pageContents)
        .where(sql`${pageContents.id} in (select jsonb_array_elements_text(${JSON.stringify(shown.map((row) => row.contentId))}::text::jsonb)::uuid)`))
        .map(({ id, title }) => [id, title]))
      const moderates = can(entry.role, 'moderate', entry.wiki.permissions)
      const last = shown.at(-1)
      return {
        changes: shown.map((row) => ({ ...show(row, moderates), page: { ...row.page, title: titles.get(row.contentId)! } })),
        next: rows.length > PART ? cursorOf(last!.revision.createdAt, last!.revision.id) : null,
      }
    },
  }
}
