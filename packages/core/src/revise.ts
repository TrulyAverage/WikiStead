import { randomUUID } from 'node:crypto'
import { type Queries, schema } from '@wikistead/db'
import { and, type Column, eq, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { Actor, Context } from './context.ts'
import type { PageRow } from './page-access.ts'
import type { PageName } from './page-names.ts'
import { can } from './permissions.ts'
import { countAttempt } from './rate-limits.ts'
import { waits } from './standing.ts'
import type { Entry } from './access.ts'
import type { Content } from './versions.ts'
import type { License } from './wikis.ts'
import { DAY, HOUR, MINUTE } from './context.ts'

const { accounts, pageContents, pages, revisions } = schema

export type RevisionKind = typeof revisions.$inferSelect['kind']

/** Someone's name next to what they wrote. */
export interface Author {
  /** What to show. */
  name: string
  /** Tells people apart, also those whose accounts are deleted. */
  username: string
  deleted: boolean
  /** Whether they wrote this somewhere else and came here with an archive. They have no account here. */
  imported: boolean
}
/** What has to be read from an account to name its owner. */
export const authorFrom = <Table extends Record<keyof AuthorRow, Column>>({ username, deletedAt, importedInto, importedName }: Table): Pick<Table, keyof AuthorRow> => ({ username, deletedAt, importedInto, importedName })
export const authorColumns = authorFrom(accounts)
export type AuthorRow = Pick<typeof accounts.$inferSelect, 'username' | 'deletedAt' | 'importedInto' | 'importedName'>
/** For joining the moderator who approved something. */
export const approvers = alias(accounts, 'approver')
export const approverColumns = authorFrom(approvers)
export function authorOf({ username, deletedAt, importedInto, importedName }: AuthorRow): Author {
  if (importedInto) return { name: importedName ?? 'Former author', username, deleted: importedName === null, imported: true }
  return { name: deletedAt ? 'Deleted account' : username, username, deleted: deletedAt !== null, imported: false }
}

export type StoredContent = Content & { id: string; hidden: boolean }

export async function readContent(queries: Queries, contentId: string): Promise<StoredContent> {
  const [row] = await queries.select().from(pageContents).where(eq(pageContents.id, contentId))
  return storedContent(row!)
}

export const storedContent = (row: typeof pageContents.$inferSelect): StoredContent =>
  ({ id: row.id, title: row.title, tags: row.tags, document: row.document as Content['document'], theme: row.themeId, hidden: row.hiddenAt !== null })

export async function findRevision(queries: Queries, pageId: string, number: number) {
  if (!Number.isInteger(number) || number < 1 || number > 2 ** 31 - 1) return null
  const [row] = await queries.select({ revision: revisions, author: authorColumns, approver: approverColumns, content: pageContents }).from(revisions)
    .innerJoin(accounts, eq(accounts.id, revisions.authorId))
    .leftJoin(approvers, eq(approvers.id, revisions.approvedBy))
    .innerJoin(pageContents, eq(pageContents.id, revisions.contentId))
    .where(and(eq(revisions.pageId, pageId), eq(revisions.number, number)))
  return row ? { ...row, content: storedContent(row.content) } : null
}

export async function addContent(queries: Queries, pageId: string, { title, tags, theme, document }: Content, { id = randomUUID() as string, license }: { id?: string; license?: License } = {}): Promise<string> {
  await queries.insert(pageContents).values({
    id, pageId, title, tags, themeId: theme, document,
    license: license ?? sql`(select w.content_license from wikis w join pages p on p.wiki_id = w.id where p.id = ${pageId})`,
  })
  return id
}

/** Adds a revision and makes it the current one. The page has to be locked. */
export async function revise(context: Context, queries: Queries, author: Pick<Actor, 'accountId'>, page: PageRow, change: {
  kind: RevisionKind; summary: string; contentId?: string; address?: PageName; restoredFrom?: number; deletedAt?: Date | null; approvedBy?: string
}): Promise<number> {
  const { kind, summary, restoredFrom, approvedBy } = change
  const { category, name } = change.address ?? page
  const number = page.revision + 1
  const contentId = change.contentId ?? page.contentId
  const at = context.now()
  const deletedAt = change.deletedAt === undefined ? page.deletedAt : change.deletedAt
  await queries.update(pages).set({ category, name, contentId, revision: number, changedAt: at, deletedAt }).where(eq(pages.id, page.id))
  await queries.insert(revisions).values({
    wikiId: page.wikiId, pageId: page.id, number, kind, contentId, category, name, authorId: author.accountId, approvedBy, summary, restoredFrom, deleted: deletedAt !== null, createdAt: at,
  })
  return number
}

/** Whether an account is so new that it gets less of everything. */
export async function isNew(context: Context, accountId: string): Promise<boolean> {
  const [account] = await context.db.select({ createdAt: accounts.createdAt }).from(accounts).where(eq(accounts.id, accountId))
  return !account || context.now().getTime() - account.createdAt.getTime() < 3 * DAY
}

/** How much one person may do. `fewer` is for new accounts and those whose work waits for a moderator. */
const LIMITS = {
  change: [
    { name: 'change', most: 60, fewer: 15, period: 10 * MINUTE },
    { name: 'change-day', most: null, fewer: 100, period: DAY },
    { name: 'change-all', most: 120, fewer: 30, period: 10 * MINUTE, everywhere: true },
  ],
  upload: [{ name: 'upload', most: 60, fewer: 20, period: HOUR }],
} satisfies Record<string, { name: string; most: number | null; fewer: number; period: number; everywhere?: boolean }[]>

/** Limits how fast someone can change wikis. Moderators are free to do as much as they need on their own. */
export async function countChange(context: Context, actor: Actor, entry: Pick<Entry, 'wiki' | 'role'>, kind: keyof typeof LIMITS = 'change'): Promise<void> {
  const { wiki, role } = entry
  if (can(role, 'moderate', wiki.permissions)) return
  const less = await isNew(context, actor.accountId) || await waits(context.db, entry, actor.accountId)
  for (const { name, most, fewer, period, ...limit } of LIMITS[kind]) {
    const count = less ? fewer : most
    if (count !== null) await countAttempt(context, { key: `${name}:${'everywhere' in limit ? '' : `${wiki.id}:`}${actor.accountId}`, count, period })
  }
}
