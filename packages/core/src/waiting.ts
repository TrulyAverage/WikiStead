import { type Queries, schema, type WaitingFile } from '@wikistead/db'
import { and, asc, count, desc, eq, inArray, isNull, lte, or, type SQL, sql, sum } from 'drizzle-orm'
import { type Entry, enter, findEntry, holdPerson, isClosed, isOpen, notAllowed, requireActor, requireOpen, writeLog } from './access.ts'
import {
  applyCreate, applyEdit, applyImage, applyRename, changeAs, conflict, join, mayCreate, mayMove, type Origin, pageAt, pageExists, plain, same, sameAddress, takeAddress, viewersAfter,
} from './apply.ts'
import { checkContent, imageName, imagesOf } from './content.ts'
import { type Actor, type Context, DAY, later, type TransferContext } from './context.ts'
import type { FileAddresses } from './file-addresses.ts'
import { copyPath, discardPaths } from './file-removal.ts'
import type { Heavy } from './heavy.ts'
import { checkLine } from './names.ts'
import { categoryOverrides, enterPage, findPageEntry, type PageEntry, pagesOpenFor } from './page-access.ts'
import { formatPageName, type PageName } from './page-names.ts'
import type { PageRef } from './pages.ts'
import { type Action, can, type Role } from './permissions.ts'
import { invalid, Problem, violatedConstraint } from './problem.ts'
import { type Author, type AuthorRow, authorColumns, authorOf, findRevision, readContent } from './revise.ts'
import { ownOn } from './elements.ts'
import { chooseLook, type Look, nameChoice, nameThemes, type ThemeChoice } from './themes.ts'
import { isUndecided } from './merge.ts'
import type { Comparison, Content, Merge, MergePart } from './versions.ts'

const { accounts, categories, files, fileVersions, pageContents, pages, waitingChanges, wikis } = schema

const MOST_WAITING = 20
const PART = 50
const KEPT = 30 * DAY
const RETRIES = 10

export type WaitingRow = typeof waitingChanges.$inferSelect
export type WaitingKind = WaitingRow['kind']

/** Names a waiting change as someone saw it. */
export interface Seen {
  id: string
  version: number
}

/** A new page that only its author and moderators can see. */
export interface WaitingPage extends Seen, Content {
  address: PageName
  at: Date
}

/** What the author of a waiting change is told on the page it is for. */
export interface OwnChange extends Seen {
  kind: WaitingKind
  at: Date
  /** The revision an edit starts from. */
  base: number | null
  /** Where the page is to move. */
  to: PageName | null
}

export interface WaitingChange extends Seen {
  kind: WaitingKind
  status: 'waiting' | 'declined'
  author: Author
  at: Date
  summary: string
  /** The title of the page, or the name of the image. */
  title: string
  page: PageRef | null
  to: PageName | null
  /** Why it was declined. */
  reason: string | null
  /** The revision an edit starts from. */
  base: number | null
  /** Whether it belongs to the person who asks. */
  own: boolean
}

export interface WaitingDetail extends WaitingChange {
  /** What the page would say. Null for renames, for images, and while a conflict is open. */
  content: Content | null
  /** The theme it would have. Null if there is no content. */
  look: Look | null
  /** The difference to what the page says now. While a conflict is open, everything that is taken whatever a moderator chooses. */
  comparison: Comparison | null
  conflict: { parts: MergePart[]; title: string | { mine: string; theirs: string }; tags: string[]; theme: ThemeChoice; revision: number } | null
  /** Who can read the page before and after a move, if that changes. */
  viewers: { before: Role; after: Role } | null
  /** The image itself, or those the page shows and that wait as well. */
  images: WaitingImage[]
  mayDecide: boolean
}

export interface WaitingImage extends Seen {
  name: string
  description: string
  url: string
  width: number
  height: number
  /** The address of the image it would replace. */
  replaces: string | null
}

export type PickedPart = 'mine' | 'theirs' | 'both'
/** What a moderator keeps where the change and the page disagree. `mine` is the author's. */
export interface Picks {
  title?: 'mine' | 'theirs'
  theme?: 'mine' | 'theirs'
  /** One for each part in conflict, in order. */
  parts: PickedPart[]
  /** The revision they were chosen for. */
  revision: number
}

const noChange = () => new Problem('no-change', 'This change is no longer waiting. Its author took it back, or someone else decided about it.')
const outdated = () => new Problem('change-outdated', 'This change was edited in the meantime. Look at the newest version first.')
const alreadyWaiting = () => new Problem('waiting-exists', 'You already have a change here that waits for a moderator. Edit it or withdraw it first.')

/**
 * The condition that someone may see a change: their own, or any if they moderate, on pages they may view. Queries have
 * to join `pages` and `categories`.
 */
export const visibleChanges = (entry: Entry, actor: Actor): SQL => and(
  eq(waitingChanges.wikiId, entry.wiki.id), pagesOpenFor(entry), isNull(pages.deletedAt),
  can(entry.role, 'moderate', entry.wiki.permissions) ? undefined : eq(waitingChanges.authorId, actor.accountId),
)!

/** For new pages, the rules of the category in their address count. */
export const categoryOfChange = and(eq(categories.wikiId, waitingChanges.wikiId), eq(categories.name, sql`coalesce(${pages.category}, ${waitingChanges.category})`))!

const isImage = sql`${waitingChanges.kind} in ('upload', 'replace')`
export const waitingImage = and(isImage, eq(waitingChanges.status, 'waiting'))!

/** How many changes wait that someone may decide about. */
export async function countWaiting(queries: Queries, entry: Entry, actor: Actor): Promise<number> {
  const [found] = await queries.select({ number: count() }).from(waitingChanges).leftJoin(pages, eq(pages.id, waitingChanges.pageId)).leftJoin(categories, categoryOfChange)
    .where(and(visibleChanges(entry, actor), eq(waitingChanges.status, 'waiting')))
  return found!.number
}

/** Someone's own waiting changes to a page. */
export async function ownChanges(queries: Queries, pageId: string, accountId: string): Promise<WaitingRow[]> {
  return queries.select().from(waitingChanges)
    .where(and(eq(waitingChanges.pageId, pageId), eq(waitingChanges.authorId, accountId), eq(waitingChanges.status, 'waiting'), sql`${waitingChanges.kind} in ('edit', 'rename')`))
    .orderBy(asc(waitingChanges.kind))
}

export const describeOwn = ({ id, version, kind, changedAt, base, category, name }: WaitingRow): OwnChange =>
  ({ id, version, kind, at: changedAt, base, to: kind === 'rename' ? { category, name } : null })

/** The new page someone has waiting at an address. */
export async function ownPage(queries: Queries, wikiId: string, accountId: string, { category, name }: PageName): Promise<WaitingPage | null> {
  const [row] = await queries.select().from(waitingChanges).where(and(
    eq(waitingChanges.wikiId, wikiId), eq(waitingChanges.authorId, accountId), eq(waitingChanges.kind, 'create'), eq(waitingChanges.status, 'waiting'),
    eq(waitingChanges.category, category), eq(waitingChanges.name, name),
  ))
  return row ? { id: row.id, version: row.version, address: { category, name }, at: row.changedAt, ...contentOf(row) } : null
}

export const contentOf = ({ content }: Pick<WaitingRow, 'content'>): Content => ({ theme: null, ...content }) as Content

const sentTwice = () => new Problem('change-outdated', 'You sent another version of this meanwhile, for example from another tab. Reload this page to go on from there.')

/**
 * Finds the waiting or declined change someone goes on with. Throws if they had an older version of it on their screen, so
 * that a forgotten tab cannot undo what they wrote since.
 */
async function ownBefore(tx: Queries, accountId: string, seen: Seen | undefined, here: SQL): Promise<WaitingRow | null> {
  const mine = and(eq(waitingChanges.authorId, accountId), here)
  const [waiting] = await tx.select().from(waitingChanges).where(and(mine, eq(waitingChanges.status, 'waiting'))).for('update')
  if (!seen) {
    if (waiting) throw sentTwice()
    return null
  }
  if (waiting && waiting.id !== seen.id) throw sentTwice()
  const [row] = waiting ? [waiting] : await tx.select().from(waitingChanges).where(and(mine, eq(waitingChanges.id, seen.id))).for('update')
  // It was approved, declined or withdrawn meanwhile. Whatever the person sends now is a new change.
  if (!row) return null
  if (row.version !== seen.version) throw sentTwice()
  return row
}

type NewRow = typeof waitingChanges.$inferInsert

/** Stores a change, in place of the one the person goes on with. */
async function put(context: Context, tx: Queries, before: WaitingRow | null, row: Omit<NewRow, 'status' | 'version'>): Promise<string> {
  const at = context.now()
  const license = row.content ? sql`(select w.content_license from ${wikis} w where w.id = ${row.wikiId})` : null
  const fresh = { status: 'waiting' as const, reason: null, decidedBy: null, decidedAt: null, revertId: null, changedAt: at, license }
  if (before?.status !== 'waiting') await requireRoom(tx, row.wikiId, row.authorId)
  try {
    if (before) {
      await tx.update(waitingChanges).set({ ...row, ...fresh, version: before.version + 1, ...(before.status === 'declined' && { createdAt: at }) }).where(eq(waitingChanges.id, before.id))
      return before.id
    } else {
      const [added] = await tx.insert(waitingChanges).values({ ...row, ...fresh, createdAt: at }).returning()
      return added!.id
    }
  } catch (error) {
    if (violatedConstraint(error)?.startsWith('waiting_')) throw alreadyWaiting()
    throw error
  }
}

async function requireRoom(tx: Queries, wikiId: string, accountId: string): Promise<void> {
  // Several requests at once could otherwise get past the limit together.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`waiting ${wikiId} ${accountId}`}, 0))`)
  // Nobody can decide about changes to a deleted page.
  const [found] = await tx.select({ number: count() }).from(waitingChanges).leftJoin(pages, eq(pages.id, waitingChanges.pageId))
    .where(and(eq(waitingChanges.wikiId, wikiId), eq(waitingChanges.authorId, accountId), eq(waitingChanges.status, 'waiting'), isNull(pages.deletedAt)))
  if (found!.number >= MOST_WAITING) {
    throw new Problem('too-many-waiting', `You have ${MOST_WAITING} changes waiting for a moderator. Wait until some of them are decided, or withdraw one.`)
  }
}

/** Lets a new page wait. The person has to be held, and the address checked. Returns the ID of the change. */
export async function submitPage(context: Context, tx: Queries, wikiId: string, accountId: string, address: PageName, content: Content, summary: string, seen?: Seen): Promise<string> {
  const here = and(eq(waitingChanges.wikiId, wikiId), eq(waitingChanges.kind, 'create'), eq(waitingChanges.category, address.category), eq(waitingChanges.name, address.name))!
  let before: WaitingRow | null = null
  if (seen) {
    const [row] = await tx.select().from(waitingChanges)
      .where(and(eq(waitingChanges.id, seen.id), eq(waitingChanges.wikiId, wikiId), eq(waitingChanges.authorId, accountId), eq(waitingChanges.kind, 'create'))).for('update')
    if (row && row.version !== seen.version) throw sentTwice()
    before = row ?? null
  } else {
    const [row] = await tx.select().from(waitingChanges).where(and(here, eq(waitingChanges.authorId, accountId), eq(waitingChanges.status, 'waiting')))
    // Someone who presses the button twice has sent one page.
    if (row && same(contentOf(row), content)) return row.id
    if (row) throw alreadyWaiting()
  }
  return put(context, tx, before, { wikiId, authorId: accountId, kind: 'create', ...address, content: plain(content), summary })
}

/** Lets an edit wait. `content` is already joined with the current revision. */
export async function submitEdit(context: Context, tx: Queries, page: { id: string; wikiId: string; revision: number }, accountId: string, content: Content, summary: string, seen?: Seen): Promise<void> {
  const [waiting] = await tx.select().from(waitingChanges).where(and(editOf(page.id), eq(waitingChanges.authorId, accountId), eq(waitingChanges.status, 'waiting')))
  if (waiting && waiting.base === page.revision && same(contentOf(waiting), content)) return
  const before = await ownBefore(tx, accountId, seen, editOf(page.id))
  await put(context, tx, before, { wikiId: page.wikiId, authorId: accountId, kind: 'edit', pageId: page.id, base: page.revision, content: plain(content), summary })
}

const editOf = (pageId: string) => and(eq(waitingChanges.pageId, pageId), eq(waitingChanges.kind, 'edit'))!

/** Lets a restored version wait as an edit. */
export async function submitRestored(context: Context, tx: Queries, page: { id: string; wikiId: string; revision: number }, accountId: string, content: Content, summary: string): Promise<void> {
  if ((await tx.select({ id: waitingChanges.id }).from(waitingChanges).where(and(editOf(page.id), eq(waitingChanges.authorId, accountId), eq(waitingChanges.status, 'waiting')))).length > 0) throw alreadyWaiting()
  await submitEdit(context, tx, page, accountId, content, summary)
}

/** Removes someone's waiting edit of a page, because a direct save or nothing takes its place. */
export async function dropEdit(tx: Queries, pageId: string, accountId: string, seen?: Seen): Promise<void> {
  const before = await ownBefore(tx, accountId, seen, editOf(pageId))
  if (before) await tx.delete(waitingChanges).where(eq(waitingChanges.id, before.id))
}

/** Removes the waiting page someone goes on with, because it is created directly now. */
export async function dropPage(tx: Queries, wikiId: string, accountId: string, seen?: Seen): Promise<void> {
  if (!seen) return
  const [row] = await tx.delete(waitingChanges)
    .where(and(eq(waitingChanges.id, seen.id), eq(waitingChanges.wikiId, wikiId), eq(waitingChanges.authorId, accountId), eq(waitingChanges.kind, 'create'))).returning()
  if (row && row.version !== seen.version) throw sentTwice()
}

export async function submitRename(context: Context, tx: Queries, page: { id: string; wikiId: string }, accountId: string, input: { to: PageName; keepRedirect: boolean; summary: string }): Promise<void> {
  const [before] = await tx.select().from(waitingChanges)
    .where(and(eq(waitingChanges.pageId, page.id), eq(waitingChanges.kind, 'rename'), eq(waitingChanges.authorId, accountId), eq(waitingChanges.status, 'waiting'))).for('update')
  await put(context, tx, before ?? null, { wikiId: page.wikiId, authorId: accountId, kind: 'rename', pageId: page.id, ...input.to, keepRedirect: input.keepRedirect, summary: input.summary })
}

export async function dropRename(tx: Queries, pageId: string, accountId: string): Promise<void> {
  await tx.delete(waitingChanges).where(and(eq(waitingChanges.pageId, pageId), eq(waitingChanges.kind, 'rename'), eq(waitingChanges.authorId, accountId), eq(waitingChanges.status, 'waiting')))
}

/** Space on a wiki that waiting and declined images take up. */
export async function bytesWaiting(tx: Queries, wikiId: string): Promise<number> {
  const [used] = await tx.select({ bytes: sum(waitingChanges.storedBytes) }).from(waitingChanges).where(eq(waitingChanges.wikiId, wikiId))
  return Number(used?.bytes ?? 0)
}

/** Lets an image wait. With `replace`, it can take the place of one with the same name that the person has waiting. */
export async function submitImage(
  context: Context, tx: Queries, image: { wikiId: string; authorId: string; pageId: string | null; name: string; fileId: string | null; file: WaitingFile; storedBytes: number }, replace: boolean,
): Promise<string> {
  const { wikiId, authorId, name } = image
  const [before] = await tx.select().from(waitingChanges)
    .where(and(eq(waitingChanges.wikiId, wikiId), eq(waitingChanges.authorId, authorId), eq(waitingChanges.name, name), waitingImage)).for('update')
  if (before && !replace) {
    throw new Problem('file-exists', `You already have an image named ${name} that waits for a moderator. Replace it, or choose another name.`, { field: 'name', details: { name, mayReplace: true } })
  }
  if (before) await discardData(context, tx, [before])
  return put(context, tx, before ?? null, { ...image, kind: image.fileId ? 'replace' : 'upload' })
}

async function discardData(context: TransferContext, tx: Queries, rows: Pick<WaitingRow, 'file'>[]): Promise<void> {
  await discardPaths(context, tx, rows.flatMap(({ file }) => (file ? [file.path, copyPath(file.path)] : [])))
}

/** Deletes changes and hands the data of their images over for removal. */
export async function discardChanges(context: TransferContext, tx: Queries, which: SQL): Promise<void> {
  await discardData(context, tx, await tx.delete(waitingChanges).where(which).returning({ file: waitingChanges.file }))
}

/** Forgets what was declined a while ago. */
export const forgetDeclined = (context: Context) => context.db.transaction((tx) =>
  discardChanges(context, tx, and(eq(waitingChanges.status, 'declined'), lte(waitingChanges.decidedAt, later(context, -KEPT)))!))

interface Joined {
  change: WaitingRow
  author: AuthorRow
  page: { id: string; category: string; name: string } | null
  title: string | null
}

export function createWaiting(context: Context, heavy: Heavy, reading: Heavy, addresses: FileAddresses) {
  const { db } = context

  const select = (queries: Queries = db) => queries.select({
    change: waitingChanges, author: authorColumns, page: { id: pages.id, category: pages.category, name: pages.name }, title: pageContents.title,
  }).from(waitingChanges)
    .innerJoin(accounts, eq(accounts.id, waitingChanges.authorId))
    .leftJoin(pages, eq(pages.id, waitingChanges.pageId))
    .leftJoin(pageContents, eq(pageContents.id, pages.contentId))
    .leftJoin(categories, categoryOfChange)

  function show({ change, author, page, title }: Joined, actor: Actor): WaitingChange {
    const { id, version, kind, status, category, name, createdAt, summary, reason } = change
    return {
      id, version, kind, status, author: authorOf(author), at: createdAt, summary, reason: status === 'declined' ? reason ?? '' : null, page,
      base: change.base, own: change.authorId === actor.accountId,
      title: kind === 'create' || kind === 'edit' ? contentOf(change).title : kind === 'rename' ? title! : name,
      to: kind === 'create' || kind === 'rename' ? { category, name } : null,
    }
  }

  /** Finds a change that someone may see. Every other one does not exist for them. */
  async function find(queries: Queries, actor: Actor, id: string): Promise<{ entry: Entry; row: Joined }> {
    const [found] = await queries.select({ wikiId: waitingChanges.wikiId }).from(waitingChanges).where(eq(waitingChanges.id, id))
    if (!found) throw noChange()
    const entry = await findEntry(queries, actor, found.wikiId)
    if (!isOpen(entry)) await enter(queries, actor, found.wikiId, 'view')
    const [row] = await select(queries).where(and(eq(waitingChanges.id, id), visibleChanges(entry, actor)))
    if (!row) throw noChange()
    return { entry, row }
  }

  /** The same for someone who decides about it, with the version they saw. */
  async function findToDecide(queries: Queries, actor: Actor | null, { id, version }: Seen) {
    const person = requireActor(actor)
    const { entry, row } = await find(queries, person, id)
    if (!can(entry.role, 'moderate', entry.wiki.permissions)) await enter(queries, actor, entry.wiki.id, 'moderate')
    if (row.change.status !== 'waiting') throw noChange()
    if (row.change.version !== version) throw outdated()
    return { person, entry, row, change: row.change }
  }

  /** Takes a waiting change out of the queue at the end of a decision. Nobody else can have decided meanwhile. */
  async function take(tx: Queries, { id, version }: Seen): Promise<void> {
    const taken = await tx.delete(waitingChanges).where(and(eq(waitingChanges.id, id), eq(waitingChanges.version, version), eq(waitingChanges.status, 'waiting'))).returning()
    if (taken.length === 0) throw noChange()
  }

  async function describeImage({ id, version, name, file, fileId }: WaitingRow): Promise<WaitingImage> {
    const [now] = fileId
      ? await db.select({ id: fileVersions.id }).from(files).innerJoin(fileVersions, and(eq(fileVersions.fileId, files.id), eq(fileVersions.number, files.version)))
        .where(and(eq(files.id, fileId), isNull(files.deletedAt)))
      : []
    return {
      id, version, name, description: file!.description, url: (await addresses.ofWaiting({ id, version, name, file })).url, width: file!.width, height: file!.height,
      // Signed, because this does not look up who may see the image otherwise.
      replaces: now ? await addresses.addressOf(`${now.id}/${encodeURIComponent(name)}`, false) : null,
    }
  }

  /** Images on a page that its author has waiting as well. */
  async function imagesFor(entry: Entry, actor: Actor, { authorId, content }: WaitingRow): Promise<WaitingImage[]> {
    const names = [...new Set(imagesOf((content as Content).document).map((name) => imageName(name)))]
    if (names.length === 0) return []
    const rows = await select().where(and(visibleChanges(entry, actor), eq(waitingChanges.authorId, authorId), waitingImage, inArray(waitingChanges.name, names))).orderBy(asc(waitingChanges.name))
    return Promise.all(rows.map(({ change }) => describeImage(change)))
  }

  /** Puts waiting images on the wiki. The person has to be allowed to do that themselves, and the author held. */
  async function approveImages(tx: Queries, actor: Actor, wikiId: string, authorId: string | null, images: Seen[]): Promise<void> {
    // The author is held already. The moderator could be blocked at this moment as well.
    await holdPerson(tx, wikiId, actor.accountId, 'change')
    const entry = await enter(tx, actor, wikiId, 'moderate')
    // In a fixed order, so that two moderators cannot wait for each other.
    for (const seen of [...images].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      const [row] = await select(tx).where(and(visibleChanges(entry, actor), eq(waitingChanges.id, seen.id), waitingImage, authorId ? eq(waitingChanges.authorId, authorId) : undefined))
      if (!row || row.change.version !== seen.version) throw outdated()
      if (!await mayMake(tx, entry, row.change)) throw notAllowed()
      await take(tx, row.change)
      await applyImage(context, tx, row.change, actor.accountId)
      await writeLog(tx, { wikiId, actor, action: 'approved', targetId: row.change.authorId, details: logged(row.change, row.page), at: context.now() })
    }
  }

  /** Whether someone could make a change themselves. */
  async function mayMake(queries: Queries, entry: Entry, { kind, pageId, category }: WaitingRow): Promise<boolean> {
    if (kind === 'create') return can(entry.role, 'create', entry.wiki.permissions, await categoryOverrides(queries, entry.wiki.id, category))
    const actions: Action[] = kind === 'replace' ? ['upload', 'delete'] : [kind]
    if (!pageId) return actions.every((action) => can(entry.role, action, entry.wiki.permissions))
    const page = await findPageEntry(queries, null, pageId)
    const overrides = [page!.category, page!.page.overrides] as const
    return actions.every((action) => can(entry.role, action, entry.wiki.permissions, ...overrides))
  }

  async function joined(page: PageEntry['page'], change: WaitingRow) {
    const [base, current] = [await findRevision(db, page.id, change.base!), await readContent(db, page.contentId)]
    return { current, ...await join(heavy, base!.content, contentOf(change), current) }
  }

  const logged = (change: WaitingRow, page: PageRef | null) => ({
    kind: change.kind, ...(change.kind === 'upload' || change.kind === 'replace' ? { image: change.name } : {}),
    ...(page ? { page: formatPageName(page), pageId: page.id } : change.kind === 'create' ? { page: formatPageName(change) } : {}),
  })
  const refOf = ({ id, category, name }: PageRef): PageRef => ({ id, category, name })

  async function approveEdit(actor: Actor, change: WaitingRow, origin: Origin, picks: Picks | undefined, images: Seen[]): Promise<PageRef> {
    for (let attempt = 0; attempt < RETRIES; attempt++) {
      const entry = await enterPage(db, actor, change.pageId!, 'edit')
      const { page } = entry
      const { current, result } = await joined(page, change)
      if (!result.ok && picks?.revision !== page.revision) throw await conflict(db, entry, result)
      const content = result.ok ? result.content : checkContent(resolve(result, picks!))
      const done = await changeAs(context, origin.author, page.wikiId, async (tx) => {
        const { page: locked } = await enterPage(tx, actor, page.id, 'edit', { lock: true })
        if (locked.revision !== page.revision) return null
        await take(tx, change)
        await approveImages(tx, actor, page.wikiId, change.authorId, images)
        if (!same(content, current)) await applyEdit(context, tx, locked, origin, content, change.summary)
        await writeLog(tx, { wikiId: page.wikiId, actor, action: 'approved', targetId: change.authorId, details: logged(change, locked), at: context.now() })
        return refOf(locked)
      })
      if (done) return done
    }
    throw new Problem('busy', 'Other people are saving this page right now. Try again in a moment.')
  }

  return {
    /**
     * What waits on a wiki, the oldest first unless `newest` is set, or what was declined lately. People who do not
     * moderate see their own.
     */
    async list(actor: Actor | null, wikiId: string, filter: { person?: string; category?: string; status?: 'waiting' | 'declined'; newest?: boolean; before?: string }): Promise<{ changes: WaitingChange[]; next: string | null }> {
      const person = requireActor(actor)
      const entry = await enter(db, actor, wikiId, 'view')
      const status = filter.status ?? 'waiting'
      const [, time, last] = /^(\d{1,13})_([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/.exec(filter.before ?? '') ?? []
      // Times in the database are finer than those in a cursor.
      const place = sql`(date_trunc('milliseconds', ${waitingChanges.createdAt}), ${waitingChanges.id})`
      const start = last ? sql`(${new Date(Number(time)).toISOString()}::timestamptz, ${last}::uuid)` : null
      const upward = status === 'waiting' && !filter.newest
      const order = upward ? asc : desc
      const rows = await select().where(and(
        visibleChanges(entry, person), eq(waitingChanges.status, status), filter.person ? eq(accounts.username, filter.person.trim().toLowerCase().replaceAll('\0', '')) : undefined,
        filter.category === undefined ? undefined : eq(sql`coalesce(${pages.category}, ${waitingChanges.category})`, filter.category),
        start ? (upward ? sql`${place} > ${start}` : sql`${place} < ${start}`) : undefined,
      )).orderBy(order(sql`date_trunc('milliseconds', ${waitingChanges.createdAt})`), order(waitingChanges.id)).limit(PART + 1)
      const shown = rows.slice(0, PART)
      const end = shown.at(-1)?.change
      return { changes: shown.map((row) => show(row, person)), next: rows.length > PART ? `${end!.createdAt.getTime()}_${end!.id}` : null }
    },

    /** One change with everything someone needs to decide about it. */
    async read(actor: Actor | null, id: string): Promise<WaitingDetail> {
      const person = requireActorOrNone(actor)
      const { entry, row } = await find(db, person, id)
      const { change } = row
      const detail: WaitingDetail = {
        ...show(row, person), content: null, look: null, comparison: null, conflict: null, viewers: null,
        images: change.kind === 'rename' ? [] : change.content ? await imagesFor(entry, person, change) : [await describeImage(change)],
        mayDecide: change.status === 'waiting' && can(entry.role, 'moderate', entry.wiki.permissions) && await mayMake(db, entry, change),
      }
      const withContent = async (content: Content) => ({ content, look: (await chooseLook(db, entry, { category: row.page?.category ?? change.category, theme: content.theme })).look })
      if (change.kind === 'create') return { ...detail, ...await withContent(contentOf(change)) }
      const page = change.pageId ? await findPageEntry(db, person, change.pageId) : null
      if (change.kind === 'rename') return { ...detail, viewers: await viewersAfter(db, page!, change) }
      if (change.kind !== 'edit') return detail
      if (change.status === 'declined') return { ...detail, ...await withContent(contentOf(change)) }
      const { current, result } = await joined(page!.page, change)
      if (!result.ok) {
        const settled: Content = {
          title: typeof result.title === 'string' ? result.title : result.title.theirs, tags: result.tags, theme: isUndecided(result.theme) ? result.theme.theirs : result.theme,
          document: { version: 1, children: result.parts.flatMap((part) => (part.kind === 'settled' ? part.elements : part.theirs)) },
        }
        return {
          ...detail, conflict: { parts: result.parts, title: result.title, tags: result.tags, theme: await nameChoice(db, entry, result.theme), revision: page!.page.revision },
          comparison: same(settled, current) ? null : await nameThemes(db, entry, await reading.compare(current, settled, await ownOn(db, entry.wiki.id, current, settled))),
        }
      }
      return { ...detail, ...await withContent(result.content), comparison: await nameThemes(db, entry, await reading.compare(current, result.content, await ownOn(db, entry.wiki.id, current, result.content))) }
    },

    /** Lets a change through. It belongs to its author, and has to be something the moderator could do themselves. */
    async approve(actor: Actor | null, id: string, input: { version: number; picks?: Picks; viewers?: Role; images?: Seen[] }): Promise<{ page: PageRef | null }> {
      const { person, entry, row, change } = await findToDecide(db, actor, { id, version: input.version })
      const wikiId = entry.wiki.id
      const origin: Origin = { author: { accountId: change.authorId }, approvedBy: person.accountId, license: change.license ?? undefined }
      const to = { category: change.category, name: change.name }
      const log = (tx: Queries, page: PageRef) =>
        writeLog(tx, { wikiId, actor: person, action: 'approved', targetId: change.authorId, details: logged(change, page), at: context.now() })

      if (change.kind === 'edit') return { page: await approveEdit(person, change, origin, input.picks, input.images ?? []) }
      if (change.kind === 'upload' || change.kind === 'replace') {
        await changeAs(context, origin.author, wikiId, async (tx) => {
          // Someone else may have decided about it since.
          await findToDecide(tx, actor, { id, version: input.version })
          await approveImages(tx, person, wikiId, null, [change])
        })
        return { page: row.page && refOf(row.page) }
      }
      if (change.kind === 'create') {
        return { page: await takeAddress(context, person, origin.author, wikiId, to, async (tx) => {
          const entry = await enter(tx, actor, wikiId, 'moderate')
          await mayCreate(tx, actor, entry, to)
          await take(tx, change)
          await approveImages(tx, person, wikiId, change.authorId, input.images ?? [])
          const page = await applyCreate(context, tx, entry, to, origin, contentOf(change), change.summary)
          if (!page) throw pageExists((await pageAt(tx, entry, to))?.may('view') ?? false)
          await log(tx, page)
          return refOf(page)
        }) }
      }
      return { page: await takeAddress(context, person, origin.author, wikiId, to, async (tx) => {
        const entry = await enterPage(tx, actor, row.page!.id, 'rename', { lock: true })
        await mayMove(tx, actor, entry, to, input.viewers)
        await take(tx, change)
        if (!sameAddress(entry.page, to)) await applyRename(context, tx, entry, origin, { to, keepRedirect: change.keepRedirect, summary: change.summary })
        await log(tx, entry.page)
        return { id: entry.page.id, ...to }
      }) }
    },

    /** Turns a change down. Its author can still see it, correct it and send it again. */
    async decline(actor: Actor | null, id: string, input: { version: number; reason: string }): Promise<void> {
      const reason = checkLine('reason', input.reason, { min: 0, max: 300 })
      await db.transaction(async (tx) => {
        const { person, entry, row, change } = await findToDecide(tx, actor, { id, version: input.version })
        const at = context.now()
        const declined = await tx.update(waitingChanges).set({ status: 'declined', reason, decidedBy: person.accountId, decidedAt: at })
          .where(and(eq(waitingChanges.id, id), eq(waitingChanges.version, input.version), eq(waitingChanges.status, 'waiting'))).returning()
        if (declined.length === 0) throw noChange()
        await writeLog(tx, { wikiId: entry.wiki.id, actor: person, action: 'declined', targetId: change.authorId, details: { ...logged(change, row.page), ...(reason && { reason }) }, at })
      })
    },

    /** Turns down everything someone has waiting, as far as the moderator can see it. Returns how much that was. */
    async declineAll(actor: Actor | null, wikiId: string, accountId: string, reason: string): Promise<number> {
      const text = checkLine('reason', reason, { min: 0, max: 300 })
      return db.transaction(async (tx) => {
        const entry = await enter(tx, actor, wikiId, 'moderate')
        const rows = await select(tx).where(and(visibleChanges(entry, actor!), eq(waitingChanges.authorId, accountId), eq(waitingChanges.status, 'waiting')))
        if (rows.length === 0) return 0
        const at = context.now()
        const declined = await tx.update(waitingChanges).set({ status: 'declined', reason: text, decidedBy: actor!.accountId, decidedAt: at })
          .where(and(eq(waitingChanges.status, 'waiting'), or(...rows.map(({ change: { id, version } }) => and(eq(waitingChanges.id, id), eq(waitingChanges.version, version)))))).returning()
        await writeLog(tx, { wikiId, actor: actor!, action: 'declined-all', targetId: accountId, details: { changes: declined.length, ...(text && { reason: text }) }, at })
        return declined.length
      })
    },

    /** Takes back one's own change, waiting or declined. */
    async withdraw(actor: Actor | null, id: string): Promise<void> {
      const { accountId } = requireActor(actor)
      await db.transaction(async (tx) => {
        const own = and(eq(waitingChanges.id, id), eq(waitingChanges.authorId, accountId))!
        const [change] = await tx.select({ wikiId: waitingChanges.wikiId }).from(waitingChanges).where(eq(waitingChanges.id, id))
        const entry = change && await findEntry(tx, actor, change.wikiId)
        // Someone who is blocked may still do this.
        if (entry && isClosed(entry.wiki.status)) requireOpen(entry)
        if ((await tx.select({ id: waitingChanges.id }).from(waitingChanges).where(own)).length === 0) throw noChange()
        await discardChanges(context, tx, own)
      })
    },
  }
}

/** For visitors a waiting change does not exist, whether they sign in or not. */
function requireActorOrNone(actor: Actor | null): Actor {
  if (!actor) throw noChange()
  return actor
}

/** Puts a page together from a moderator's choices. */
function resolve({ parts, title, tags, theme }: Merge & { ok: false }, picks: Picks): Content {
  const incomplete = () => invalid('picks', 'Choose a version for every difference.')
  const chosen = [...picks.parts]
  const children = parts.flatMap((part) => {
    if (part.kind === 'settled') return part.elements
    const pick = chosen.shift()
    if (!pick || !['mine', 'theirs', 'both'].includes(pick)) throw incomplete()
    return [...(pick === 'theirs' ? [] : part.mine), ...(pick === 'mine' ? [] : part.theirs)]
  })
  if (chosen.length > 0) throw incomplete()
  const picked = <Value>(value: Value | { mine: Value; theirs: Value }, pick: 'mine' | 'theirs' | undefined): Value => {
    if (!isUndecided(value)) return value as Value
    if (pick !== 'mine' && pick !== 'theirs') throw incomplete()
    return value[pick] as Value
  }
  return { title: picked(title, picks.title), tags, theme: picked(theme, picks.theme), document: { version: 1, children } }
}
