import { type Queries, schema } from '@wikistead/db'
import { and, asc, desc, eq, exists, gte, inArray, isNotNull, isNull, lte, or, type SQL, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { type Entry, enter, holdPerson, notAllowed, requireActor, writeLog } from './access.ts'
import { addBlock, type BlockInput, checkBlock, judge, removeBlock } from './blocks.ts'
import type { Actor, Context } from './context.ts'
import { visibleFiles } from './files.ts'
import { categoryOfPage, pagesOpenFor } from './page-access.ts'
import { formatPageName, type PageName } from './page-names.ts'
import { can } from './permissions.ts'
import { invalid, Problem, violatedConstraint } from './problem.ts'
import { addressKey, type HistoryEntry, type PagePlan, type PageState, planPage, settleAddresses } from './revert-plan.ts'
import { type Author, authorColumns, authorOf } from './revise.ts'
import { categoryOfChange, visibleChanges } from './waiting.ts'
import { fillWords } from './search.ts'

const { accounts, categories, files, fileVersions, pageContents, pages, revertItems, reverts, revisions, waitingChanges } = schema

const RETRIES = 10
const FOREVER = new Date(8.64e15)

/** Null for `since` means from the beginning. Null for `until` means up to the moment of reverting. */
export interface RevertRange {
  since: Date | null
  until: Date | null
}

export type LeftReason = 'changed-since' | 'address-taken' | 'hidden-version' | 'waiting-exists'

export interface RevertItem {
  on: 'page' | 'file' | 'change'
  id: string
  title: string
  address: string
  /** What the person had done, as kinds of revisions or events with commas between. */
  what: string
  reason?: LeftReason
  deleted: boolean
  /** The revisions of a page that show the difference. Null if there is nothing to compare. */
  link: { from: number; to: number } | null
}

export type RevertCounts = Record<'edits' | 'pages' | 'renames' | 'deletions' | 'images', number>

export interface RevertPreview {
  person: Author
  reverted: RevertItem[]
  left: RevertItem[]
  /** How many waiting changes would be declined. */
  waiting: number
  /** Whether some of the person's work is on pages the moderator may not open. */
  hidden: boolean
  counts: RevertCounts
}

export interface RevertSummary {
  id: string
  accountId: string
  person: Author
  by: Author
  at: Date
  since: Date | null
  until: Date
  undone: { by: Author; at: Date } | null
}

export interface RevertView extends RevertSummary {
  reverted: RevertItem[]
  left: RevertItem[]
  /** What undoing the revert could not bring back. */
  notUndone: RevertItem[]
  waiting: number
  hidden: boolean
  mayUndo: boolean
}

const noRevert = () => new Problem('no-revert', 'There is no such revert, or you may not see it.')

type Kind = typeof revisions.$inferSelect['kind'] | typeof fileVersions.$inferSelect['kind']
type Step = HistoryEntry & { id: string; kind: Kind; description: string }

/** A page or an image that someone changed. */
interface Subject {
  on: 'page' | 'file'
  id: string
  title: string
  visible: boolean
  history: Step[]
}
/** What becomes of it. `next` is null if it is left alone. */
interface Outcome {
  subject: Subject
  now: Step
  plan: Exclude<PagePlan<Step>, { do: 'nothing' }>
  reason: LeftReason | null
}
/** A new state for a page or an image. `source` is the version of the image that holds the data. */
interface Move {
  id: string
  number: number
  now: PageState
  next: PageState
  source: string
  description: string
  /** Addresses that only the person's work gave to the page. */
  made: PageName[]
}

const DATA = '\n'
const list = (ids: string[]): SQL => sql`(select jsonb_array_elements_text(${JSON.stringify(ids)}::text::jsonb)::uuid)`

export function createReverts(context: Context) {
  const { db } = context

  const during = (time: typeof revisions.createdAt | typeof fileVersions.createdAt, { since, until }: RevertRange) =>
    and(since ? gte(time, since) : undefined, until ? lte(time, until) : undefined)

  /** Everything someone touched in a range, with its whole history. With `lock`, none of it can change any more. */
  async function subjects(queries: Queries, entry: Entry, accountId: string, range: RevertRange, lock: boolean): Promise<Subject[]> {
    const wikiId = entry.wiki.id
    const touched = exists(queries.select({ id: revisions.id }).from(revisions)
      .where(and(eq(revisions.pageId, pages.id), eq(revisions.authorId, accountId), during(revisions.createdAt, range))) as never)
    const touchedFile = exists(queries.select({ id: fileVersions.id }).from(fileVersions)
      .where(and(eq(fileVersions.fileId, files.id), eq(fileVersions.authorId, accountId), during(fileVersions.createdAt, range))) as never)
    if (lock) {
      // In a fixed order, so that two reverts cannot wait for each other.
      await queries.select({ id: pages.id }).from(pages).where(and(eq(pages.wikiId, wikiId), touched)).orderBy(asc(pages.id)).for('no key update')
      await queries.select({ id: files.id }).from(files).where(and(eq(files.wikiId, wikiId), touchedFile)).orderBy(asc(files.id)).for('no key update')
    }
    const foundPages = await queries.select({
      id: pages.id, title: pageContents.title, visible: sql<boolean>`${and(pagesOpenFor(entry), or(isNull(pages.deletedAt), pagesOpenFor(entry, 'delete')))}`,
    }).from(pages).innerJoin(pageContents, eq(pageContents.id, pages.contentId)).leftJoin(categories, categoryOfPage).where(and(eq(pages.wikiId, wikiId), touched)).orderBy(asc(pages.id))
    const mayDelete = can(entry.role, 'delete', entry.wiki.permissions)
    const foundFiles = await queries.select({
      id: files.id, title: files.name, visible: sql<boolean>`coalesce(${and(visibleFiles(entry), mayDelete ? undefined : isNull(files.deletedAt))}, false)`,
    }).from(files).leftJoin(pages, eq(pages.id, files.pageId)).leftJoin(categories, categoryOfPage).where(and(eq(files.wikiId, wikiId), touchedFile)).orderBy(asc(files.id))
    const result = [...foundPages.map((page) => ({ on: 'page' as const, ...page, history: [] as Step[] })), ...foundFiles.map((file) => ({ on: 'file' as const, ...file, history: [] as Step[] }))]
    const byId = new Map(result.map((subject) => [subject.id, subject]))

    const undone = (column: typeof revisions.pageId | typeof fileVersions.fileId, revertId: typeof revisions.revertId | typeof fileVersions.revertId) =>
      sql<boolean>`(${revertId} is not null and count(*) over (partition by ${column}, ${revertId}) > 1)`
    const steps = foundPages.length === 0 ? [] : await queries.select({
      of: revisions.pageId, id: revisions.id, number: revisions.number, kind: revisions.kind, authorId: revisions.authorId, at: revisions.createdAt, revertId: revisions.revertId,
      undone: undone(revisions.pageId, revisions.revertId), contentId: revisions.contentId, category: revisions.category, name: revisions.name, deleted: revisions.deleted,
    }).from(revisions).where(sql`${revisions.pageId} in ${list(foundPages.map(({ id }) => id))}`).orderBy(asc(revisions.pageId), asc(revisions.number))
    for (const { of, ...step } of steps) byId.get(of)!.history.push({ ...step, description: '' })
    const events = foundFiles.length === 0 ? [] : await queries.select({
      of: fileVersions.fileId, id: fileVersions.id, number: fileVersions.number, kind: fileVersions.kind, authorId: fileVersions.authorId, at: fileVersions.createdAt,
      revertId: fileVersions.revertId, undone: undone(fileVersions.fileId, fileVersions.revertId), path: fileVersions.path, description: fileVersions.description, deleted: fileVersions.deleted,
    }).from(fileVersions).where(sql`${fileVersions.fileId} in ${list(foundFiles.map(({ id }) => id))}`).orderBy(asc(fileVersions.fileId), asc(fileVersions.number))
    for (const { of, path, ...step } of events) {
      const subject = byId.get(of)!
      subject.history.push({ ...step, contentId: path + DATA + step.description, category: '', name: subject.title })
    }
    return result
  }

  /** Which of these moves cannot be made, because someone else has the address or because the text is hidden. */
  async function obstacles(queries: Queries, wikiId: string, on: 'page' | 'file', moves: Move[]): Promise<Map<string, LeftReason>> {
    const found = new Map<string, LeftReason>()
    if (on === 'page') {
      const texts = moves.filter(({ now, next }) => now.contentId !== next.contentId).map(({ next }) => next.contentId)
      const hidden = new Set((texts.length === 0 ? [] : await queries.select({ id: pageContents.id }).from(pageContents)
        .where(and(isNotNull(pageContents.hiddenAt), sql`${pageContents.id} in ${list(texts)}`))).map(({ id }) => id))
      for (const { id, now, next } of moves) if (now.contentId !== next.contentId && hidden.has(next.contentId)) found.set(id, 'hidden-version')
    }
    const open = moves.filter(({ id }) => !found.has(id))
    const ids = list(open.map(({ id }) => id))
    const wanted = JSON.stringify(open.filter(({ next }) => !next.deleted).map(({ next: { category, name } }) => ({ category, name })))
    const others = open.length === 0 ? [] : on === 'page'
      ? await queries.select({ category: pages.category, name: pages.name }).from(pages).where(and(
        eq(pages.wikiId, wikiId), isNull(pages.deletedAt), sql`${pages.id} not in ${ids}`,
        sql`(${pages.category}, ${pages.name}) in (select x.category, x.name from jsonb_to_recordset(${wanted}::text::jsonb) as x(category text, name text))`,
      ))
      : await queries.select({ category: sql<string>`''`, name: files.name }).from(files).where(and(
        eq(files.wikiId, wikiId), isNull(files.deletedAt), sql`${files.id} not in ${ids}`,
        sql`${files.name} in (select x.name from jsonb_to_recordset(${wanted}::text::jsonb) as x(name text))`,
      ))
    const { leave } = settleAddresses(open.map(({ id, now, next }) => ({ pageId: id, now, next })), new Set(others.map(addressKey)))
    for (const id of leave) found.set(id, 'address-taken')
    return found
  }

  function moveOf({ subject, now, plan }: Outcome): Move | null {
    if (plan.do !== 'set') return null
    const work = new Set(plan.work)
    const others = new Set(subject.history.filter((step) => step.revertId === null && !work.has(step)).map(addressKey))
    const made = subject.on === 'page' ? plan.work.filter((step) => !others.has(addressKey(step))).map(({ category, name }) => ({ category, name })) : []
    return { id: subject.id, number: now.number, now, next: plan.state, source: plan.source.id, description: plan.source.description, made }
  }

  /** Stops the addresses a person made up from leading to these pages. Returns those that did. */
  async function dropRedirects(tx: Queries, wikiId: string, moves: Move[]): Promise<Map<string, PageName[]>> {
    const made = moves.flatMap(({ id, made }) => made.map((address) => ({ id, ...address })))
    const dropped = new Map<string, PageName[]>()
    if (made.length === 0) return dropped
    const rows = await tx.execute<{ id: string; category: string; name: string }>(sql`delete from redirects r where r.wiki_id = ${wikiId}::uuid and (r.page_id, r.category, r.name) in (
      select x.id, x.category, x.name from jsonb_to_recordset(${JSON.stringify(made)}::text::jsonb) as x(id uuid, category text, name text)) returning r.page_id as id, r.category, r.name`)
    for (const { id, ...address } of rows) dropped.set(id, [...dropped.get(id) ?? [], address])
    return dropped
  }

  async function restoreRedirects(tx: Queries, wikiId: string, redirects: (PageName & { id: string })[]): Promise<void> {
    if (redirects.length === 0) return
    await tx.execute(sql`insert into redirects (wiki_id, category, name, page_id)
      select ${wikiId}::uuid, x.category, x.name, x.id from jsonb_to_recordset(${JSON.stringify(redirects)}::text::jsonb) as x(id uuid, category text, name text)
      where not exists (select from pages p where p.wiki_id = ${wikiId}::uuid and p.category = x.category and p.name = x.name and p.deleted_at is null)
      on conflict do nothing`)
  }

  /** What reverting would do. Everything without anything to do is left out. */
  async function plan(queries: Queries, entry: Entry, accountId: string, range: RevertRange, lock = false): Promise<{ outcomes: Outcome[]; hidden: boolean }> {
    const span = { target: accountId, since: range.since ?? new Date(0), until: range.until ?? FOREVER }
    const all = (await subjects(queries, entry, accountId, range, lock)).flatMap((subject): Outcome[] => {
      const plan = planPage(subject.history, span)
      return plan.do === 'nothing' ? [] : [{ subject, now: subject.history.at(-1)!, plan, reason: plan.do === 'leave' ? plan.reason : null }]
    })
    const outcomes = all.filter(({ subject }) => subject.visible)
    for (const on of ['page', 'file'] as const) {
      const moves = outcomes.filter(({ subject }) => subject.on === on).flatMap((outcome) => moveOf(outcome) ?? [])
      const problems = await obstacles(queries, entry.wiki.id, on, moves)
      for (const outcome of outcomes) if (outcome.subject.on === on) outcome.reason ??= problems.get(outcome.subject.id) ?? null
    }
    return { outcomes, hidden: outcomes.length < all.length }
  }

  const kinds = (work: Step[]) => [...new Set(work.map(({ kind }) => kind))].join(',')

  function describe({ subject, now, plan, reason }: Outcome): RevertItem {
    return {
      on: subject.on, id: subject.id, title: subject.title, address: subject.on === 'page' ? formatPageName(now) : subject.title, what: kinds(plan.work), deleted: now.deleted,
      ...(reason && { reason }), link: subject.on === 'page' && plan.from !== null ? { from: plan.from, to: now.number } : null,
    }
  }

  function count(outcomes: Outcome[]): RevertCounts {
    const counts = { edits: 0, pages: 0, renames: 0, deletions: 0, images: 0 }
    for (const { subject, plan, reason } of outcomes) {
      if (reason) continue
      for (const { kind } of plan.work) {
        if (subject.on === 'file') counts.images++
        else if (kind === 'create' || kind === 'undelete') counts.pages++
        else if (kind === 'rename') counts.renames++
        else if (kind === 'delete') counts.deletions++
        else counts.edits++
      }
    }
    return counts
  }

  /** Someone's waiting changes in a range, and whether some are where the moderator may not look. */
  async function waitingOf(queries: Queries, entry: Entry, actor: Actor, accountId: string, range: RevertRange): Promise<{ ids: string[]; hidden: boolean }> {
    const rows = await queries.select({ id: waitingChanges.id, visible: sql<boolean>`coalesce(${visibleChanges(entry, actor)}, false)` }).from(waitingChanges)
      .leftJoin(pages, eq(pages.id, waitingChanges.pageId)).leftJoin(categories, categoryOfChange)
      .where(and(eq(waitingChanges.wikiId, entry.wiki.id), eq(waitingChanges.authorId, accountId), eq(waitingChanges.status, 'waiting'), during(waitingChanges.changedAt as never, range)))
    return { ids: rows.filter(({ visible }) => visible).map(({ id }) => id), hidden: rows.some(({ visible }) => !visible) }
  }

  /** Puts pages and images into new states, all with a few statements. They have to be locked, and their addresses free. */
  async function apply(tx: Queries, wikiId: string, authorId: string, revertId: string, on: 'page' | 'file', moves: Move[], { keepRedirects = false } = {}): Promise<void> {
    if (moves.length === 0) return
    const at = sql`${context.now().toISOString()}::timestamptz`
    const ids = list(moves.map(({ id }) => id))
    if (on === 'file') {
      const rows = sql`jsonb_to_recordset(${JSON.stringify(moves.map(({ id, next, source, description }) => ({ id, deleted: next.deleted, source, description })))}::text::jsonb)
        as x(id uuid, deleted boolean, source uuid, description text)`
      await tx.execute(sql`update files set deleted_at = ${at} where id in ${ids}`)
      await tx.execute(sql`update files f set version = f.version + 1, description = x.description, deleted_at = case when x.deleted then ${at} end from ${rows} where f.id = x.id`)
      await tx.execute(sql`insert into file_versions
        (wiki_id, file_id, number, kind, author_id, path, description, deleted, revert_id, type, width, height, page_width, page_height, bytes, stored_bytes, created_at)
        select v.wiki_id, v.file_id, f.version, 'revert', ${authorId}::uuid, v.path, x.description, x.deleted, ${revertId}::uuid, v.type, v.width, v.height, v.page_width, v.page_height, v.bytes, 0, ${at}
        from ${rows} join files f on f.id = x.id join file_versions v on v.id = x.source`)
      return
    }
    const rows = sql`jsonb_to_recordset(${JSON.stringify(moves.map(({ id, now, next }) => ({ id, content: next.contentId, category: next.category, name: next.name, deleted: next.deleted, was: now })))}::text::jsonb)
      as x(id uuid, content uuid, category text, name text, deleted boolean, was jsonb)`
    // Off their addresses first. Only deleted pages can share one, and pages may be about to swap theirs.
    await tx.execute(sql`update pages set deleted_at = ${at} where id in ${ids}`)
    await tx.execute(sql`update pages p set category = x.category, name = x.name, content_id = x.content, revision = p.revision + 1, changed_at = ${at},
      deleted_at = case when x.deleted then ${at} end from ${rows} where p.id = x.id`)
    await tx.execute(sql`insert into revisions (wiki_id, page_id, number, kind, content_id, category, name, author_id, summary, deleted, revert_id, created_at)
      select p.wiki_id, p.id, p.revision, 'revert', p.content_id, p.category, p.name, ${authorId}::uuid, '', x.deleted, ${revertId}::uuid, ${at} from ${rows} join pages p on p.id = x.id`)
    await tx.execute(sql`delete from redirects r using ${rows} where not x.deleted and r.wiki_id = ${wikiId}::uuid and r.category = x.category and r.name = x.name`)
    if (!keepRedirects) return
    await tx.execute(sql`insert into redirects (wiki_id, category, name, page_id)
      select ${wikiId}::uuid, x.was->>'category', x.was->>'name', x.id from ${rows}
      where not x.deleted and not (x.was->>'deleted')::boolean and (x.was->>'category', x.was->>'name') <> (x.category, x.name)
        and not exists (select from pages p where p.wiki_id = ${wikiId}::uuid and p.category = x.was->>'category' and p.name = x.was->>'name' and p.deleted_at is null)
      on conflict (wiki_id, category, name) do update set page_id = excluded.page_id`)
  }

  /** Runs a change of many pages again if someone took one of the addresses while it ran, and prepares them for searching. */
  async function repeat<Result>(wikiId: string, change: (tx: Queries) => Promise<Result>): Promise<Result> {
    for (let attempt = 1; ; attempt++) {
      try {
        const result = await db.transaction(change)
        // Other texts are the current ones now. With many pages this takes a moment, so nobody waits for it.
        context.background(fillWords(context, wikiId))
        return result
      } catch (error) {
        const deadlock = error instanceof Error && (error.cause as { code?: string } | undefined)?.code === '40P01'
        if (attempt === RETRIES || !(deadlock || ['pages_address', 'files_name'].includes(violatedConstraint(error) ?? ''))) throw error
      }
    }
  }

  function checkRange({ since, until }: RevertRange): RevertRange {
    for (const [field, time] of Object.entries({ since, until })) if (time && Number.isNaN(time.getTime())) throw invalid(field, 'Enter a date and a time.')
    if (since && since > (until ?? context.now())) throw invalid('until', 'The end has to be after the beginning.')
    return { since, until }
  }

  async function addItems(tx: Queries, items: (typeof revertItems.$inferInsert)[]): Promise<void> {
    for (let start = 0; start < items.length; start += 1000) await tx.insert(revertItems).values(items.slice(start, start + 1000))
  }

  const undoer = alias(accounts, 'undoer')
  const reverter = alias(accounts, 'reverter')
  const select = (queries: Queries = db) => queries.select({
    revert: reverts, person: authorColumns, by: { username: reverter.username, deletedAt: reverter.deletedAt }, undoneBy: { username: undoer.username, deletedAt: undoer.deletedAt },
  }).from(reverts).innerJoin(accounts, eq(accounts.id, reverts.targetId)).innerJoin(reverter, eq(reverter.id, reverts.actorId)).leftJoin(undoer, eq(undoer.id, reverts.undoneBy))
  const summary = ({ revert, person, by, undoneBy }: Awaited<ReturnType<typeof select>>[number]): RevertSummary => ({
    id: revert.id, accountId: revert.targetId, person: authorOf(person), by: authorOf(by), at: revert.createdAt, since: revert.since, until: revert.until,
    undone: revert.undoneAt && { by: authorOf(undoneBy!), at: revert.undoneAt },
  })

  /** Finds a revert for someone who moderates its wiki. */
  async function enterRevert(queries: Queries, actor: Actor | null, id: string, lock = false) {
    const query = queries.select().from(reverts).where(eq(reverts.id, id))
    const [revert] = lock ? await query.for('no key update') : await query
    if (!revert) throw noRevert()
    return { revert, entry: await enter(queries, actor, revert.wikiId, 'moderate') }
  }

  /** Everything a revert dealt with, and whether the moderator may see it. */
  async function itemsOf(queries: Queries, entry: Entry, actor: Actor, revertId: string) {
    const mayDelete = can(entry.role, 'delete', entry.wiki.permissions)
    // What the revert itself deleted is no secret to those who could see it before.
    const ofPages = await queries.select({
      item: revertItems, page: pages, title: pageContents.title,
      visible: sql<boolean>`${and(pagesOpenFor(entry), or(isNull(pages.deletedAt), eq(pages.revision, revertItems.number), pagesOpenFor(entry, 'delete')))}`,
    }).from(revertItems).innerJoin(pages, eq(pages.id, revertItems.pageId)).innerJoin(pageContents, eq(pageContents.id, pages.contentId)).leftJoin(categories, categoryOfPage)
      .where(eq(revertItems.revertId, revertId)).orderBy(asc(pageContents.title), asc(pages.id))
    const ofFiles = await queries.select({
      item: revertItems, file: files,
      visible: sql<boolean>`coalesce(${and(visibleFiles(entry), mayDelete ? undefined : or(isNull(files.deletedAt), eq(files.version, revertItems.number)))}, false)`,
    }).from(revertItems).innerJoin(files, eq(files.id, revertItems.fileId)).leftJoin(pages, eq(pages.id, files.pageId)).leftJoin(categories, categoryOfPage)
      .where(eq(revertItems.revertId, revertId)).orderBy(asc(files.name), asc(files.id))
    const ofChanges = await queries.select({ item: revertItems, change: waitingChanges, visible: sql<boolean>`coalesce(${visibleChanges(entry, actor)}, false)` })
      .from(revertItems).innerJoin(waitingChanges, eq(waitingChanges.id, revertItems.changeId)).leftJoin(pages, eq(pages.id, waitingChanges.pageId)).leftJoin(categories, categoryOfChange)
      .where(eq(revertItems.revertId, revertId))
    return { ofPages, ofFiles, ofChanges, hidden: [...ofPages, ...ofFiles, ...ofChanges].some(({ visible }) => !visible) }
  }

  return {
    /** What reverting someone's work would do. */
    async preview(actor: Actor | null, wikiId: string, accountId: string, range: RevertRange): Promise<RevertPreview> {
      const entry = await enter(db, requireActor(actor), wikiId, 'moderate')
      await judge(db, actor!, wikiId, entry.role, accountId)
      const checked = checkRange(range)
      const { outcomes, hidden } = await plan(db, entry, accountId, checked)
      const waiting = await waitingOf(db, entry, actor!, accountId, checked)
      const [person] = await db.select(authorColumns).from(accounts).where(eq(accounts.id, accountId))
      return {
        person: authorOf(person!), reverted: outcomes.filter(({ reason }) => !reason).map(describe), left: outcomes.filter(({ reason }) => reason).map(describe),
        waiting: waiting.ids.length, hidden: hidden || waiting.hidden, counts: count(outcomes),
      }
    },

    /**
     * Takes back what someone did, as far as nobody changed it since, and declines what they have waiting. With `block`,
     * they cannot go on in between.
     */
    async revert(actor: Actor | null, wikiId: string, accountId: string, { block, ...range }: RevertRange & { block?: BlockInput }): Promise<{ id: string }> {
      const person = requireActor(actor)
      await enter(db, person, wikiId, 'moderate')
      const checked = checkRange(range)
      const ban = block && checkBlock(context, block)
      return repeat(wikiId, async (tx) => {
        // Waits for what the person is saving right now, and lets nothing in until this is done.
        await holdPerson(tx, wikiId, accountId, 'judge')
        const entry = await enter(tx, person, wikiId, 'moderate')
        const target = await judge(tx, person, wikiId, entry.role, accountId)
        if (ban && target === 'owner') throw notAllowed('An owner cannot be blocked. Give them another role first.')
        const { outcomes } = await plan(tx, entry, accountId, checked, true)
        const waiting = await waitingOf(tx, entry, person, accountId, checked)
        const at = context.now()
        const [added] = await tx.insert(reverts).values({ wikiId, targetId: accountId, actorId: person.accountId, since: checked.since, until: checked.until ?? at, createdAt: at }).returning()
        const revertId = added!.id
        const movesOf = (on: 'page' | 'file') => outcomes.filter(({ subject, reason }) => subject.on === on && !reason).flatMap((outcome) => moveOf(outcome) ?? [])
        const redirects = await dropRedirects(tx, wikiId, movesOf('page'))
        for (const on of ['page', 'file'] as const) await apply(tx, wikiId, person.accountId, revertId, on, movesOf(on))
        if (waiting.ids.length > 0) {
          await tx.update(waitingChanges).set({ status: 'declined', reason: '', decidedBy: person.accountId, decidedAt: at, revertId }).where(sql`${waitingChanges.id} in ${list(waiting.ids)}`)
        }
        await addItems(tx, [
          ...outcomes.map(({ subject, now, plan, reason }) => ({
            revertId, ...(subject.on === 'page' ? { pageId: subject.id } : { fileId: subject.id }), result: reason ? 'left' as const : 'reverted' as const, reason,
            what: kinds(plan.work), number: reason ? null : now.number + 1, redirects: redirects.get(subject.id),
          })),
          ...waiting.ids.map((changeId) => ({ revertId, changeId, result: 'reverted' as const })),
        ])
        const left = outcomes.filter(({ reason }) => reason).length
        await writeLog(tx, { wikiId, actor: person, action: 'reverted', targetId: accountId, at, details: { revertId, ...checked, ...count(outcomes), waiting: waiting.ids.length, left } })
        if (ban) {
          // Last, because this keeps everyone from changing members and settings until the end.
          const { role } = await enter(tx, person, wikiId, 'moderate', { lock: true })
          await addBlock(context, tx, person, wikiId, accountId, await judge(tx, person, wikiId, role, accountId), ban)
        }
        return { id: revertId }
      })
    },

    async read(actor: Actor | null, id: string): Promise<RevertView> {
      const person = requireActor(actor)
      const { revert, entry } = await enterRevert(db, person, id)
      const [row] = await select().where(eq(reverts.id, id))
      const { ofPages, ofFiles, ofChanges, hidden } = await itemsOf(db, entry, person, id)
      const mayUndo = !revert.undoneAt && !hidden && await judge(db, person, revert.wikiId, entry.role, revert.targetId).then(() => true, () => false)
      const items = [
        ...ofPages.filter(({ visible }) => visible).map(({ item, page, title }): { item: typeof item; view: RevertItem } => ({ item, view: {
          on: 'page', id: page.id, title, address: formatPageName(page), what: item.what, deleted: page.deletedAt !== null, link: item.number ? { from: item.number - 1, to: item.number } : null,
        } })),
        ...ofFiles.filter(({ visible }) => visible).map(({ item, file }): { item: typeof item; view: RevertItem } =>
          ({ item, view: { on: 'file', id: file.id, title: file.name, address: file.name, what: item.what, deleted: file.deletedAt !== null, link: null } })),
      ]
      const changes = ofChanges.filter(({ visible }) => visible).map(({ item, change }): { item: typeof item; view: RevertItem } => ({ item, view: {
        on: 'change', id: change.id, title: change.content?.title ?? change.name, address: change.name, what: change.kind, deleted: false, link: null,
      } }))
      const because = ({ item, view }: (typeof items)[number]): RevertItem => (item.reason ? { ...view, reason: item.reason as LeftReason } : view)
      return {
        ...summary(row!), hidden, mayUndo, waiting: changes.length,
        reverted: items.filter(({ item }) => item.result === 'reverted').map(({ view }) => view),
        left: items.filter(({ item }) => item.result === 'left').map(because),
        notUndone: revert.undoneAt ? [...items, ...changes].filter(({ item }) => item.result === 'reverted' && item.reason).map(because) : [],
      }
    },

    /** Brings back what a revert took away, except where someone changed it since. */
    async undo(actor: Actor | null, id: string, { unblock }: { unblock: boolean }): Promise<{ left: number }> {
      const person = requireActor(actor)
      const { revert } = await enterRevert(db, person, id)
      const { wikiId, targetId } = revert
      return repeat(wikiId, async (tx) => {
        await holdPerson(tx, wikiId, targetId, 'judge')
        const { revert, entry } = await enterRevert(tx, person, id, true)
        await judge(tx, person, wikiId, entry.role, targetId)
        if (revert.undoneAt) throw new Problem('already-undone', 'This revert was already undone.')
        await tx.select({ id: pages.id }).from(pages).where(inArray(pages.id, tx.select({ id: revertItems.pageId }).from(revertItems).where(eq(revertItems.revertId, id)) as never)).orderBy(asc(pages.id)).for('no key update')
        await tx.select({ id: files.id }).from(files).where(inArray(files.id, tx.select({ id: revertItems.fileId }).from(revertItems).where(eq(revertItems.revertId, id)) as never)).orderBy(asc(files.id)).for('no key update')
        const { ofPages, ofFiles, ofChanges, hidden } = await itemsOf(tx, entry, person, id)
        if (hidden) throw notAllowed('This revert includes pages you may not open. Ask an owner to undo it.')
        const problems = new Map<string, LeftReason>()

        const pageMoves: Move[] = []
        const done = ofPages.filter(({ item }) => item.result === 'reverted')
        const before = new Map((done.length === 0 ? [] : await tx.select({ revision: revisions }).from(revisions).innerJoin(revertItems, and(eq(revertItems.pageId, revisions.pageId), eq(revisions.number, sql`${revertItems.number} - 1`)))
          .where(eq(revertItems.revertId, id))).map(({ revision }) => [revision.pageId, revision]))
        for (const { item, page } of done) {
          const next = before.get(page.id)!
          if (page.revision !== item.number) problems.set(item.id, 'changed-since')
          else pageMoves.push({ id: page.id, number: page.revision, now: { ...page, deleted: page.deletedAt !== null }, next, source: next.id, description: '', made: [] })
        }
        const fileMoves: Move[] = []
        const doneFiles = ofFiles.filter(({ item }) => item.result === 'reverted')
        const versions = new Map((doneFiles.length === 0 ? [] : await tx.select({ version: fileVersions }).from(fileVersions).innerJoin(revertItems, and(eq(revertItems.fileId, fileVersions.fileId), eq(fileVersions.number, sql`${revertItems.number} - 1`)))
          .where(eq(revertItems.revertId, id))).map(({ version }) => [version.fileId, version]))
        for (const { item, file } of doneFiles) {
          const { id: source, description, deleted } = versions.get(file.id)!
          const place = { contentId: source, category: '', name: file.name }
          if (file.version !== item.number) problems.set(item.id, 'changed-since')
          else fileMoves.push({ id: file.id, number: file.version, now: { ...place, deleted: file.deletedAt !== null }, next: { ...place, deleted }, source, description, made: [] })
        }
        for (const [on, moves, rows] of [['page', pageMoves, done], ['file', fileMoves, doneFiles]] as const) {
          const found = await obstacles(tx, wikiId, on, moves)
          for (const { item } of rows) {
            const reason = found.get((item.pageId ?? item.fileId)!)
            if (reason) problems.set(item.id, reason)
          }
          await apply(tx, wikiId, person.accountId, id, on, moves.filter((move) => !found.has(move.id)), { keepRedirects: true })
        }

        await restoreRedirects(tx, wikiId, done.flatMap(({ item }) => (problems.has(item.id) ? [] : (item.redirects ?? []).map((address) => ({ id: item.pageId!, ...address })))))

        const again = new Set((await tx.execute<{ id: string }>(sql`update waiting_changes w set status = 'waiting', reason = null, decided_by = null, decided_at = null, revert_id = null
          where w.revert_id = ${id}::uuid and w.status = 'declined' and not exists (
            select from waiting_changes o where o.author_id = w.author_id and o.wiki_id = w.wiki_id and o.status = 'waiting' and case
              when w.kind in ('edit', 'rename') then o.kind = w.kind and o.page_id = w.page_id
              when w.kind = 'create' then o.kind = 'create' and o.category = w.category and o.name = w.name
              else o.kind in ('upload', 'replace') and o.name = w.name end)
          returning w.id`)).map(({ id }) => id))
        // Whatever its author corrected and sent again waits already.
        for (const { item, change } of ofChanges) if (!again.has(change.id) && change.revertId === id) problems.set(item.id, 'waiting-exists')

        for (const reason of new Set(problems.values())) {
          const ids = [...problems].filter(([, other]) => other === reason).map(([id]) => id)
          await tx.update(revertItems).set({ reason }).where(sql`${revertItems.id} in ${list(ids)}`)
        }
        const at = context.now()
        await tx.update(reverts).set({ undoneAt: at, undoneBy: person.accountId }).where(eq(reverts.id, id))
        await writeLog(tx, { wikiId, actor: person, action: 'revert-undone', targetId, at, details: { revertId: id, left: problems.size } })
        if (unblock) {
          await enter(tx, person, wikiId, 'moderate', { lock: true })
          await removeBlock(context, tx, person, wikiId, targetId)
        }
        return { left: problems.size }
      })
    },

    /** Every revert of someone's work, the latest first. */
    async list(actor: Actor | null, wikiId: string, accountId: string): Promise<RevertSummary[]> {
      await enter(db, requireActor(actor), wikiId, 'moderate')
      return (await select().where(and(eq(reverts.wikiId, wikiId), eq(reverts.targetId, accountId))).orderBy(desc(reverts.createdAt)).limit(100)).map(summary)
    },
  }
}
