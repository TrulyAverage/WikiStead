import { type Queries, schema } from '@wikistead/db'
import { and, desc, eq, inArray, isNull, or, type SQL, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { type Entry, enter } from './access.ts'
import type { Actor, Context } from './context.ts'
import { cursorOf, olderThan } from './cursors.ts'
import { LOG_ACTIONS, type LogAction, type LogGroup } from './log-actions.ts'
import { categoryOfPage, pagesOpenFor } from './page-access.ts'
import { parsePageName } from './page-names.ts'
import { can, type Overrides } from './permissions.ts'
import { type Author, authorColumns, authorFrom, authorOf } from './revise.ts'

const { accounts, categories, moderationLog, pages } = schema

const PART = 50

export interface LogEntry {
  id: string
  at: Date
  /** Null for what no person did, or nobody knows any more. */
  actor: Author | 'operator' | null
  action: LogAction
  target: Author | null
  details: Record<string, unknown>
  /** Whether `details` name a page that can be opened. */
  page: 'open' | 'deleted' | null
  /** An entry about a page the reader may not open. It has no details. */
  hidden: boolean
  /** Whether it happened before the wiki was restored here from an archive. */
  imported: boolean
}

export interface LogFilter {
  group?: LogGroup
  /** Whoever did something or had something done to them. */
  person?: string
  before?: string
}

const targets = alias(accounts, 'target')

/** One part of a log, the latest first. */
export async function readLog(queries: Queries, which: SQL, before: string | undefined) {
  const rows = await queries.select({ log: moderationLog, actor: authorColumns, target: authorFrom(targets) }).from(moderationLog)
    .leftJoin(accounts, eq(accounts.id, moderationLog.actorId)).leftJoin(targets, eq(targets.id, moderationLog.targetId))
    .where(and(which, olderThan(moderationLog.createdAt, moderationLog.id, before)))
    .orderBy(desc(sql`date_trunc('milliseconds', ${moderationLog.createdAt})`), desc(moderationLog.id)).limit(PART + 1)
  const last = rows[PART - 1]?.log
  return { rows: rows.slice(0, PART), next: rows.length > PART ? cursorOf(last!.createdAt, last!.id) : null }
}

export function createLog({ db }: Context) {
  /** Which pages named in the log this person may open, and in which state they are. */
  async function openPages(queries: Queries, entry: Entry, ids: string[]): Promise<{ existing: Set<string>; open: Map<string, 'open' | 'deleted'> }> {
    if (ids.length === 0) return { existing: new Set(), open: new Map() }
    const rows = await queries.select({ id: pages.id, deletedAt: pages.deletedAt, visible: sql<boolean>`${and(pagesOpenFor(entry), or(isNull(pages.deletedAt), pagesOpenFor(entry, 'delete')))}` })
      .from(pages).leftJoin(categories, categoryOfPage).where(and(eq(pages.wikiId, entry.wiki.id), inArray(pages.id, ids)))
    return {
      existing: new Set(rows.map(({ id }) => id)),
      open: new Map(rows.filter(({ visible }) => visible).map(({ id, deletedAt }) => [id, deletedAt ? 'deleted' : 'open'])),
    }
  }

  return {
    /** What moderators and admins did on a wiki, the latest first. */
    async list(actor: Actor | null, wikiId: string, filter: LogFilter): Promise<{ entries: LogEntry[]; next: string | null }> {
      const entry = await enter(db, actor, wikiId, 'moderate')
      const person = filter.person?.trim().toLowerCase().replaceAll('\0', '�')
      const byOperator = sql`coalesce(${moderationLog.details}->>'operator', '') = 'true'`
      const { rows, next } = await readLog(db, and(
        eq(moderationLog.wikiId, wikiId),
        filter.group ? inArray(moderationLog.action, Object.entries(LOG_ACTIONS).filter(([, group]) => group === filter.group).map(([action]) => action)) : undefined,
        // Looking for an operator by name does not show what they did as one.
        person ? or(eq(targets.username, person), and(eq(accounts.username, person), sql`not ${byOperator}`)) : undefined,
      )!, filter.before)

      const { existing, open } = await openPages(db, entry, [...new Set(rows.flatMap(({ log }) => (typeof log.details.pageId === 'string' ? [log.details.pageId] : [])))])
      const rules = new Map((await db.select().from(categories).where(eq(categories.wikiId, wikiId))).map(({ name, overrides }) => [name, overrides as Overrides]))
      function mayName(action: string, { pageId, page }: Record<string, unknown>): boolean {
        if (entry.role === 'owner') return true
        if (action === 'remove-page') return false
        if (typeof pageId === 'string' && existing.has(pageId)) return open.has(pageId)
        if (typeof pageId === 'string') return false
        // Work on a page that never came to be.
        const category = typeof page === 'string' ? parsePageName(page)?.category ?? '' : ''
        return can(entry.role, 'view', entry.wiki.permissions, rules.get(category))
      }

      return {
        entries: rows.map(({ log, actor, target }) => {
          const { operator, imported, ...details } = log.details
          const hidden = !mayName(log.action, details)
          return {
            id: log.id, at: log.createdAt, action: log.action as LogAction, target: target && authorOf(target), hidden, imported: imported === true,
            actor: operator === true ? 'operator' : actor && authorOf(actor),
            details: hidden ? {} : details, page: hidden ? null : open.get(String(details.pageId)) ?? null,
          }
        }),
        next,
      }
    },
  }
}
