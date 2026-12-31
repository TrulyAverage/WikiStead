import { type Queries, schema } from '@wikistead/db'
import { and, asc, countDistinct, desc, eq, inArray, isNotNull, isNull, type SQL, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { type Entry, enter, findEntry, refuse, requireOpen, requireOperator, writeLog } from './access.ts'
import { type Actor, type Context, DAY, HOUR } from './context.ts'
import { cursorOf, olderThan } from './cursors.ts'
import { visibleFiles } from './files.ts'
import { checkLine, checkText } from './names.ts'
import { categoryOfPage, enterPage, noPage, pagesOpenFor } from './page-access.ts'
import { formatPageName } from './page-names.ts'
import type { createPeople } from './people.ts'
import { can } from './permissions.ts'
import { Problem } from './problem.ts'
import { countAttempt, networkOf } from './rate-limits.ts'
import { type Author, authorColumns, authorOf } from './revise.ts'

const { accounts, categories, files, pageContents, pages, reports, wikis } = schema

const PART = 25
/** How many reports about one thing are shown at once. */
const MOST = 100

export type ReportSubject = { page: string } | { file: string } | { person: string } | 'wiki'

export interface ReportGroup {
  /** `name` is what people call it. `address` is what leads there. */
  about: { kind: 'page' | 'file' | 'person' | 'wiki'; id: string; name: string; address: string; deleted: boolean }
  /** The first reports about it. `total` is how many there are. */
  reports: { id: string; by: Author | null; text: string; at: Date }[]
  total: number
  settled: { by: string; at: Date; note: string } | null
}

export interface ReportFilter {
  settled?: boolean
  before?: string
}

const people = alias(accounts, 'person')
const settlers = alias(accounts, 'settler')
/** What a report is about. One about the wiki names nothing else. */
const subject = sql<string>`coalesce(${reports.pageId}, ${reports.fileId}, ${reports.personId}, ${reports.wikiId})`

/** The condition that someone may see a report. Queries have to join files, pages and categories. */
function visibleReports(entry: Entry): SQL {
  const page = and(pagesOpenFor(entry), sql`(${pages.deletedAt} is null or ${pagesOpenFor(entry, 'delete')})`)
  const file = and(visibleFiles(entry), can(entry.role, 'delete', entry.wiki.permissions) ? undefined : isNull(files.deletedAt))
  return and(
    eq(reports.wikiId, entry.wiki.id), eq(reports.toOperator, false),
    sql`case when ${reports.pageId} is not null then ${page} when ${reports.fileId} is not null then ${file} else true end`,
  )!
}
const forOperators = eq(reports.toOperator, true)

const fileOf = eq(files.id, reports.fileId)
const pageOf = eq(pages.id, sql`coalesce(${reports.pageId}, ${files.pageId})`)

/** How many things there are open reports about. */
export async function countReports(queries: Queries, entry: Entry): Promise<number> {
  const [found] = await queries.select({ count: countDistinct(subject) }).from(reports).leftJoin(files, fileOf).leftJoin(pages, pageOf).leftJoin(categories, categoryOfPage)
    .where(and(visibleReports(entry), isNull(reports.settledAt)))
  return found!.count
}

export function createReports(context: Context, profiles: ReturnType<typeof createPeople>) {
  const { db } = context

  async function list(visible: SQL, { settled = false, before }: ReportFilter): Promise<{ groups: ReportGroup[]; next: string | null }> {
    // Reports that were settled together stay together. Something reported again since is a group of its own.
    const time = settled ? sql`max(${reports.settledAt})` : sql`max(${reports.createdAt})`
    const parts = await db.select({ subject: sql<string>`${subject}`.as('subject'), time: sql<Date>`date_trunc('milliseconds', ${time})`.mapWith(reports.createdAt).as('time'), total: sql<number>`count(*)::int`.as('total') })
      .from(reports).leftJoin(files, fileOf).leftJoin(pages, pageOf).leftJoin(categories, categoryOfPage)
      .where(and(visible, settled ? isNotNull(reports.settledAt) : isNull(reports.settledAt)))
      .groupBy(subject, ...(settled ? [reports.settledAt] : []))
      .having(olderThan(time, subject, before))
      .orderBy(desc(sql`date_trunc('milliseconds', ${time})`), desc(subject)).limit(PART + 1)
    const shown = parts.slice(0, PART)
    const last = shown.at(-1)
    const groups = await Promise.all(shown.map(async (part): Promise<ReportGroup[]> => {
      const rows = await db.select({
        report: reports, by: authorColumns, page: pages, title: pageContents.title, file: files, person: { username: people.username, deletedAt: people.deletedAt },
        wiki: { name: wikis.name, address: wikis.address }, settler: settlers.username,
      }).from(reports)
        .innerJoin(wikis, eq(wikis.id, reports.wikiId))
        .leftJoin(accounts, eq(accounts.id, reports.reporterId)).leftJoin(settlers, eq(settlers.id, reports.settledBy)).leftJoin(people, eq(people.id, reports.personId))
        .leftJoin(files, fileOf).leftJoin(pages, pageOf)
        .leftJoin(pageContents, eq(pageContents.id, pages.contentId)).leftJoin(categories, categoryOfPage)
        .where(and(visible, eq(subject, part.subject), settled ? sql`date_trunc('milliseconds', ${reports.settledAt}) = ${part.time.toISOString()}::timestamptz` : isNull(reports.settledAt)))
        .orderBy(asc(reports.createdAt), asc(reports.id)).limit(MOST)
      // Something can vanish between the two questions.
      const [first] = rows
      return first ? [{
        about: aboutOf(first), total: part.total,
        reports: rows.map(({ report, by }) => ({ id: report.id, by: by && authorOf(by), text: report.text, at: report.createdAt })),
        settled: first.report.settledAt ? { by: first.settler ?? '', at: first.report.settledAt, note: first.report.note ?? '' } : null,
      }] : []
    }))
    return { groups: groups.flat(), next: parts.length > PART ? cursorOf(last!.time, last!.subject) : null }
  }

  /** Closes the reports a moderator has read. Any that came in since stay open. */
  async function settle(tx: Queries, actor: Actor, visible: SQL, ids: string[], note: string) {
    const text = checkLine('note', note, { min: 0, max: 300 })
    const found = ids.length === 0 ? [] : await tx.select({ id: reports.id }).from(reports).leftJoin(files, fileOf).leftJoin(pages, pageOf).leftJoin(categories, categoryOfPage)
      .where(and(visible, inArray(reports.id, ids.slice(0, MOST))))
    const settled = found.length === 0 ? [] : await tx.update(reports).set({ settledAt: context.now(), settledBy: actor.accountId, note: text })
      .where(and(inArray(reports.id, found.map(({ id }) => id)), isNull(reports.settledAt))).returning()
    if (settled.length === 0) throw new Problem('already-settled', 'Someone else already settled this.')
    return { settled, note: text }
  }

  return {
    /** Tells the people who look after a wiki about something. A report about the wiki itself goes to the operators. */
    async send(actor: Actor | null, wikiId: string, { about, text: written, ip }: { about: ReportSubject; text: string; ip: string }): Promise<void> {
      const row: Partial<typeof reports.$inferInsert> = {}
      if (about === 'wiki') {
        const entry = await findEntry(db, actor, wikiId)
        // Members whom the wiki has shut out are the ones most likely to need this.
        if (entry.member) requireOpen(entry)
        else await enter(db, actor, wikiId, 'view')
      } else {
        // Single pages can be open although the wiki is not.
        const entry = 'person' in about ? await enter(db, actor, wikiId, 'view') : await findEntry(db, actor, wikiId)
        requireOpen(entry)
        if (entry.block) refuse(actor, entry)
        if ('page' in about) {
          const { page } = await enterPage(db, actor, about.page, 'view')
          if (page.wikiId !== wikiId) throw noPage()
          row.pageId = page.id
        } else if ('file' in about) {
          const [file] = await db.select({ id: files.id }).from(files).leftJoin(pages, eq(pages.id, files.pageId)).leftJoin(categories, categoryOfPage)
            .where(and(eq(files.wikiId, wikiId), eq(files.id, about.file), isNull(files.deletedAt), visibleFiles(entry)))
          if (!file) throw new Problem('no-file', 'There is no such image, or you may not see it.')
          row.fileId = file.id
        } else row.personId = (await profiles.find(actor, wikiId, about.person)).accountId
      }
      const text = checkText('text', written, { min: 1, max: 1000 })
      if (actor?.verified) await countAttempt(context, { key: `report:${actor.accountId}`, count: 10, period: HOUR })
      else {
        await countAttempt(context, { key: `report:${networkOf(ip)}`, count: 5, period: HOUR })
        await countAttempt(context, { key: `reports:${wikiId}${about === 'wiki' ? ':operator' : ''}`, count: 50, period: DAY })
      }
      await db.insert(reports).values({ ...row, wikiId, toOperator: about === 'wiki', reporterId: actor?.accountId ?? null, text, createdAt: context.now() })
    },

    /** Reports to the moderators, by what they are about. Those with the latest report come first. */
    async list(actor: Actor | null, wikiId: string, filter: ReportFilter) {
      return list(visibleReports(await enter(db, actor, wikiId, 'moderate')), filter)
    },

    async settle(actor: Actor | null, wikiId: string, ids: string[], note: string): Promise<void> {
      await db.transaction(async (tx) => {
        const entry = await enter(tx, actor, wikiId, 'moderate')
        const { settled, note: text } = await settle(tx, actor!, visibleReports(entry), ids, note)
        const [first] = settled
        const [named] = await tx.select({ image: files.name, page: { id: pages.id, category: pages.category, name: pages.name } }).from(reports)
          .leftJoin(files, fileOf).leftJoin(pages, pageOf).where(eq(reports.id, first!.id))
        await writeLog(tx, {
          wikiId, actor: actor!, action: 'reports-settled', ...(first!.personId && { targetId: first!.personId }), at: context.now(),
          details: { reports: settled.length, ...(text && { note: text }), ...(named?.image && { image: named.image }), ...(named?.page && { page: formatPageName(named.page), pageId: named.page.id }) },
        })
      })
    },

    /** Reports about wikis, for the people who run the installation. */
    async listForOperators(actor: Actor | null, filter: ReportFilter) {
      requireOperator(actor)
      return list(forOperators, filter)
    },

    async settleForOperators(actor: Actor | null, ids: string[], note: string): Promise<void> {
      const person = requireOperator(actor)
      await db.transaction(async (tx) => {
        const { settled, note: text } = await settle(tx, person, forOperators, ids, note)
        const [wiki] = await tx.select({ address: wikis.address, name: wikis.name }).from(wikis).where(eq(wikis.id, settled[0]!.wikiId))
        await writeLog(tx, { wikiId: null, actor: person, action: 'reports-settled', details: { reports: settled.length, ...(text && { note: text }), wiki: wiki!.address, name: wiki!.name }, at: context.now() })
      })
    },
  }
}

function aboutOf(row: {
  report: typeof reports.$inferSelect; page: typeof pages.$inferSelect | null; title: string | null; file: typeof files.$inferSelect | null
  person: { username: string; deletedAt: Date | null } | null; wiki: { name: string; address: string }
}): ReportGroup['about'] {
  const { report, page, title, file, person, wiki } = row
  if (report.pageId) return { kind: 'page', id: report.pageId, name: title!, address: formatPageName(page!), deleted: page!.deletedAt !== null }
  if (report.fileId) return { kind: 'file', id: report.fileId, name: file!.name, address: file!.name, deleted: file!.deletedAt !== null }
  if (report.personId) return { kind: 'person', id: report.personId, name: authorOf(person!).name, address: person!.username, deleted: person!.deletedAt !== null }
  return { kind: 'wiki', id: report.wikiId, ...wiki, deleted: false }
}
