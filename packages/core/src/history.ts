import { schema } from '@wikistead/db'
import { and, type Column, desc, eq, isNotNull, isNull, lt, or, sql } from 'drizzle-orm'
import { enter, type Entry, holdPerson, requireVerified, writeLog } from './access.ts'
import { checkSummary } from './content.ts'
import type { Actor, Context } from './context.ts'
import { type FileEventKind, visibleFiles } from './files.ts'
import { cursorOf, olderThan } from './cursors.ts'
import type { Heavy } from './heavy.ts'
import { checkLine } from './names.ts'
import { categoryOfPage, enterPage, pagesOpenFor } from './page-access.ts'
import { formatPageName, type PageName } from './page-names.ts'
import type { PageEntryInList } from './pages.ts'
import { can } from './permissions.ts'
import { Problem } from './problem.ts'
import { ownOn } from './elements.ts'
import { saveWords } from './search.ts'
import { approverColumns, approvers, type Author, type AuthorRow, authorColumns, authorOf, countChange, findRevision, revise, type RevisionKind } from './revise.ts'
import { waits } from './standing.ts'
import { chooseLook, type Look, nameThemes } from './themes.ts'
import type { Comparison, Content } from './versions.ts'
import { type createWaiting, submitRestored, type WaitingChange } from './waiting.ts'

const { accounts, categories, files, fileVersions, pageContents, pages, revisions } = schema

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
  /** Who let it through, if it had to wait. Only moderators learn that. */
  approvedBy: Author | null
}

export interface PageChange extends RevisionView {
  on: 'page'
  page: PageEntryInList & { deleted: boolean }
}

export interface FileChange {
  on: 'file'
  id: string
  kind: FileEventKind
  author: Author
  approvedBy: Author | null
  at: Date
  file: { id: string; name: string; deleted: boolean }
  page: (PageName & { id: string }) | null
}

export interface WaitingItem extends WaitingChange {
  on: 'waiting'
}

export type Change = PageChange | FileChange | WaitingItem

export interface ChangeFilter {
  person?: string
  category?: string
  before?: string
  /** Without it, everything that happened. What waits has not happened yet. */
  state?: 'waiting' | 'approved' | 'direct'
}

const columns = { revision: revisions, author: authorColumns, approver: approverColumns, hiddenAt: pageContents.hiddenAt }

function show(row: { revision: typeof revisions.$inferSelect; author: AuthorRow; approver: AuthorRow | null; hiddenAt: Date | null }, moderates: boolean): RevisionView {
  const { id, number, kind, category, name, summary, summaryHiddenAt, restoredFrom, createdAt } = row.revision
  const visible = summaryHiddenAt === null || moderates
  return {
    id, number, kind, restoredFrom, at: createdAt, author: authorOf(row.author), approvedBy: moderates && row.approver ? authorOf(row.approver) : null,
    address: visible ? { category, name } : null, summary: visible ? summary : null,
    contentHidden: row.hiddenAt !== null, summaryHidden: summaryHiddenAt !== null,
  }
}

const stateIs = (approvedBy: Column, { state }: ChangeFilter) => (state === 'approved' ? isNotNull(approvedBy) : state === 'direct' ? isNull(approvedBy) : undefined)

export function createHistory(context: Context, heavy: Heavy, waiting: ReturnType<typeof createWaiting>) {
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
        .leftJoin(approvers, eq(approvers.id, revisions.approvedBy))
        .innerJoin(pageContents, eq(pageContents.id, revisions.contentId))
        .where(and(eq(revisions.pageId, pageId), before ? lt(revisions.number, before) : undefined))
        .orderBy(desc(revisions.number)).limit(PART + 1)
      return { revisions: rows.slice(0, PART).map((row) => show(row, may('moderate'))), more: rows.length > PART }
    },

    async read(actor: Actor | null, pageId: string, number: number): Promise<RevisionView & Content & { look: Look }> {
      const { entry, found } = await open(actor, pageId, number)
      const { title, tags, theme, document, hidden } = found.content
      const { look } = await chooseLook(db, entry, { category: entry.page.category, theme })
      return { ...show({ ...found, hiddenAt: hidden ? new Date() : null }, entry.may('moderate')), title, tags, theme, document, look }
    },

    async compare(actor: Actor | null, pageId: string, from: number, to: number): Promise<Comparison> {
      const [before, after] = [await open(actor, pageId, from), await open(actor, pageId, to)]
      return nameThemes(db, before.entry, await heavy.compare(before.found.content, after.found.content, await ownOn(db, before.entry.wiki.id, before.found.content, after.found.content)))
    },

    /** Brings an old version back as a new revision. `base` is the revision the person saw as the current one. */
    async restore(actor: Actor | null, pageId: string, number: number, input: { summary: string; base: number }): Promise<{ revision: number; waiting: boolean }> {
      const summary = checkSummary(input.summary)
      const entry = await enterPage(db, actor, pageId, 'edit')
      const person = requireVerified(actor)
      await countChange(context, person, entry)
      return db.transaction(async (tx) => {
        await holdPerson(tx, entry.wiki.id, person.accountId, 'change')
        const { page, ...now } = await enterPage(tx, actor, pageId, 'edit', { lock: true })
        const found = await findRevision(tx, pageId, number)
        if (!found) throw new Problem('no-revision', 'This page has no such version.')
        if (found.content.hidden) throw new Problem('hidden', 'This version is hidden. A moderator has to show it again before it can be restored.')
        if (input.base !== page.revision) throw new Problem('conflict', 'Someone else changed this page in the meantime. Look at the newest version first.')
        if (found.content.id === page.contentId) return { revision: page.revision, waiting: false }
        if (await waits(tx, now, person.accountId)) {
          await submitRestored(context, tx, page, person.accountId, found.content, summary)
          return { revision: page.revision, waiting: true }
        }
        await saveWords(tx, page.id, found.content.id, found.content)
        return { revision: await revise(context, tx, person, page, { kind: 'restore', summary, contentId: found.content.id, restoredFrom: number }), waiting: false }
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
    async changes(actor: Actor | null, wikiId: string, filter: ChangeFilter): Promise<{ changes: Change[]; next: string | null }> {
      const entry = await enter(db, actor, wikiId, 'view')
      if (filter.state === 'waiting') {
        if (!actor) return { changes: [], next: null }
        const { person, category, before } = filter
        const { changes, next } = await waiting.list(actor, wikiId, { person, category, before, newest: true })
        return { changes: changes.map((change) => ({ on: 'waiting', ...change })), next }
      }
      const rows = await db.select({
        ...columns, page: { id: pages.id, category: pages.category, name: pages.name }, contentId: pages.contentId, deletedAt: pages.deletedAt,
      }).from(revisions)
        .innerJoin(accounts, eq(accounts.id, revisions.authorId))
        .leftJoin(approvers, eq(approvers.id, revisions.approvedBy))
        .innerJoin(pageContents, eq(pageContents.id, revisions.contentId))
        .innerJoin(pages, eq(pages.id, revisions.pageId))
        .leftJoin(categories, categoryOfPage)
        .where(and(
          eq(revisions.wikiId, wikiId), pagesOpenFor(entry), or(isNull(pages.deletedAt), pagesOpenFor(entry, 'delete')),
          filter.person ? eq(accounts.username, filter.person.trim().toLowerCase().replaceAll('\0', '')) : undefined,
          filter.category === undefined ? undefined : eq(pages.category, filter.category),
          stateIs(revisions.approvedBy, filter), olderThan(revisions.createdAt, revisions.id, filter.before),
        ))
        .orderBy(desc(sql`date_trunc('milliseconds', ${revisions.createdAt})`), desc(revisions.id)).limit(PART + 1)
      const events = await fileChanges(entry, filter)
      const all = [
        ...rows.map((row) => ({ id: row.revision.id, at: row.revision.createdAt, row })),
        ...events.map((event) => ({ id: event.id, at: event.at, event })),
      ].sort((a, b) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? 1 : -1))
      const part = all.slice(0, PART)
      const shown = part.flatMap((change) => ('row' in change ? [change.row] : []))
      const titles = new Map((await db.select({ id: pageContents.id, title: pageContents.title }).from(pageContents)
        .where(sql`${pageContents.id} in (select jsonb_array_elements_text(${JSON.stringify(shown.map((row) => row.contentId))}::text::jsonb)::uuid)`))
        .map(({ id, title }) => [id, title]))
      const moderates = can(entry.role, 'moderate', entry.wiki.permissions)
      const last = part.at(-1)
      return {
        changes: part.map((change) => ('row' in change
          ? { on: 'page', ...show(change.row, moderates), page: { ...change.row.page, title: titles.get(change.row.contentId)!, deleted: change.row.deletedAt !== null } }
          : change.event)),
        next: all.length > PART ? cursorOf(last!.at, last!.id) : null,
      }
    },
  }

  /** The same for images, one more than fits into a part. */
  async function fileChanges(entry: Entry, filter: ChangeFilter): Promise<FileChange[]> {
    const moderates = can(entry.role, 'moderate', entry.wiki.permissions)
    const mayDelete = can(entry.role, 'delete', entry.wiki.permissions)
    const rows = await db.select({
      version: fileVersions, author: authorColumns, approver: approverColumns, file: files, page: { id: pages.id, category: pages.category, name: pages.name },
    }).from(fileVersions)
      .innerJoin(files, eq(files.id, fileVersions.fileId))
      .innerJoin(accounts, eq(accounts.id, fileVersions.authorId))
      .leftJoin(approvers, eq(approvers.id, fileVersions.approvedBy))
      .leftJoin(pages, eq(pages.id, files.pageId)).leftJoin(categories, categoryOfPage)
      .where(and(
        eq(fileVersions.wikiId, entry.wiki.id), visibleFiles(entry), mayDelete ? undefined : isNull(files.deletedAt),
        filter.person ? eq(accounts.username, filter.person.trim().toLowerCase().replaceAll('\0', '')) : undefined,
        filter.category === undefined ? undefined : eq(sql`coalesce(${pages.category}, '')`, filter.category),
        stateIs(fileVersions.approvedBy, filter), olderThan(fileVersions.createdAt, fileVersions.id, filter.before),
      ))
      .orderBy(desc(sql`date_trunc('milliseconds', ${fileVersions.createdAt})`), desc(fileVersions.id)).limit(PART + 1)
    return rows.map(({ version, author, approver, file, page }) => ({
      on: 'file', id: version.id, kind: version.kind, author: authorOf(author), at: version.createdAt,
      approvedBy: moderates && approver ? authorOf(approver) : null,
      file: { id: file.id, name: file.name, deleted: file.deletedAt !== null }, page,
    }))
  }
}
