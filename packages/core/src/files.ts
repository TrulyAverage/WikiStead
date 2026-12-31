import { randomUUID } from 'node:crypto'
import type { Readable } from 'node:stream'
import { type Queries, schema } from '@wikistead/db'
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, or, type SQL, sql, sum } from 'drizzle-orm'
import { type Entry, enter, findEntry, holdPerson, refuse, requireOpen, requireVerified } from './access.ts'
import { type Actor, type Context, HOUR, later } from './context.ts'
import { type FileAddresses, type Signature } from './file-addresses.ts'
import { copyPath } from './file-removal.ts'
import { imageName } from './content.ts'
import { cleanImage } from './images.ts'
import { checkLine } from './names.ts'
import { categoryOfPage, enterPage, pagesOpenFor } from './page-access.ts'
import type { PageName } from './page-names.ts'
import { can, type Overrides, type Permissions, type Role } from './permissions.ts'
import { Problem, violatedConstraint } from './problem.ts'
import { type Author, authorColumns, authorOf, countChange } from './revise.ts'
import { requireStanding, waits } from './standing.ts'
import { bytesWaiting, categoryOfChange, submitImage, visibleChanges, waitingImage } from './waiting.ts'

const { accounts, categories, fileRemovals, files, fileVersions, pages, waitingChanges, wikis } = schema

const LIST_SIZE = 50

export type FileEventKind = typeof fileVersions.$inferSelect['kind']

export interface FileView {
  id: string
  name: string
  description: string
  /** The page it was uploaded for. */
  page: (PageName & { id: string }) | null
  /** The full image, and what pages show of it. */
  url: string
  pageUrl: string
  width: number
  height: number
  bytes: number
  type: string
  uploadedBy: Author
  at: Date
  deleted: boolean
  can: { replace: boolean; delete: boolean }
}

export interface FileVersion {
  number: number
  kind: FileEventKind
  author: Author
  at: Date
  url: string
  width: number
  height: number
  bytes: number
}

export interface UploadInput {
  pageId: string | null
  name: string
  description: string
  data: Buffer
  replace: boolean
}

type FileRow = typeof files.$inferSelect
type VersionRow = typeof fileVersions.$inferSelect

interface Joined {
  file: FileRow
  version: VersionRow
  author: { username: string; deletedAt: Date | null }
  page: { id: string; category: string; name: string; overrides: Record<string, string>; deletedAt: Date | null } | null
  category: Record<string, string> | null
}

const noFile = () => new Problem('no-file', 'There is no image with this name, or you may not see it.')

/** Where a list goes on. Deleted images can share a name, so the place includes the id. */
function isAfter(place: string): SQL {
  const [name, id = ''] = place.replaceAll('\0', '').split('/')
  return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id) ? sql`(${files.name}, ${files.id}) > (${name}, ${id}::uuid)` : gt(files.name, name!)
}

/** The condition that someone may see an image in a list. Queries have to join `pages` and `categories`. */
export function visibleFiles(entry: Entry): SQL {
  const general = can(entry.role, 'view', entry.wiki.permissions) ? isNull(files.pageId) : undefined
  return or(general, and(isNotNull(files.pageId), pagesOpenFor(entry), or(isNull(pages.deletedAt), pagesOpenFor(entry, 'delete'))))!
}

export function createFiles(context: Context, { addressOf, isSigned, ofWaiting }: FileAddresses) {
  const { db, files: store } = context
  const select = (queries: Queries = db) => queries.select({
    file: files, version: fileVersions, author: authorColumns,
    page: { id: pages.id, category: pages.category, name: pages.name, overrides: pages.overrides, deletedAt: pages.deletedAt }, category: categories.overrides,
  }).from(files)
    .innerJoin(fileVersions, and(eq(fileVersions.fileId, files.id), eq(fileVersions.number, files.version)))
    .innerJoin(accounts, eq(accounts.id, fileVersions.authorId))
    .leftJoin(pages, eq(pages.id, files.pageId))
    .leftJoin(categories, categoryOfPage)

  /** Images of a deleted page are, like the page, only there for people who may delete it. */
  function may(role: Role, action: 'view' | 'upload' | 'delete', permissions: Permissions, { page, category }: Pick<Joined, 'page' | 'category'>): boolean {
    const allowed = (action: 'view' | 'upload' | 'delete') => can(role, action, permissions, (category ?? {}) as Overrides, (page?.overrides ?? {}) as Overrides)
    return allowed(action) && (!page?.deletedAt || allowed('delete'))
  }

  /** Addresses of an image. Whether everyone may see it decides if they are signed. */
  async function addresses({ wiki }: Pick<Entry, 'wiki'>, row: Pick<Joined, 'file' | 'version' | 'page' | 'category'>) {
    const open = wiki.status === 'active' && !row.file.deletedAt && may('visitor', 'view', wiki.permissions, row)
    const name = encodeURIComponent(row.file.name)
    const url = await addressOf(`${row.version.id}/${name}`, open)
    return { url, pageUrl: row.version.pageWidth ? await addressOf(`${row.version.id}/page/${name}`, open) : url }
  }

  async function show(entry: Entry, actor: Actor | null, row: Joined): Promise<FileView> {
    const { file, version, page } = row
    const own = actor !== null && await firstAuthor(db, file.id) === actor.accountId && may(entry.role, 'upload', entry.wiki.permissions, row)
    const change = own || may(entry.role, 'delete', entry.wiki.permissions, row)
    return {
      id: file.id, name: file.name, description: file.description, page: page && { id: page.id, category: page.category, name: page.name },
      ...await addresses(entry, row), width: version.width, height: version.height, bytes: version.bytes, type: version.type,
      uploadedBy: authorOf(row.author), at: version.createdAt, deleted: file.deletedAt !== null,
      can: { replace: change && may(entry.role, 'upload', entry.wiki.permissions, row), delete: change },
    }
  }

  async function firstAuthor(queries: Queries, fileId: string): Promise<string | null> {
    const [first] = await queries.select({ authorId: fileVersions.authorId }).from(fileVersions).where(and(eq(fileVersions.fileId, fileId), eq(fileVersions.number, 1)))
    return first?.authorId ?? null
  }

  /** Finds an image this person may see. */
  async function enterFile(queries: Queries, actor: Actor | null, fileId: string, { lock = false } = {}): Promise<{ entry: Entry; row: Joined; mayChange: boolean }> {
    if (lock) await queries.select({ id: files.id }).from(files).where(eq(files.id, fileId)).for('no key update')
    const [row] = await select(queries).where(eq(files.id, fileId))
    if (!row) throw noFile()
    const entry = await enterAny(queries, actor, row.file.wikiId)
    if (!may(entry.role, 'view', entry.wiki.permissions, row)) throw noFile()
    const own = actor !== null && await firstAuthor(queries, fileId) === actor.accountId && may(entry.role, 'upload', entry.wiki.permissions, row)
    const mayChange = own || may(entry.role, 'delete', entry.wiki.permissions, row)
    if (row.file.deletedAt && !mayChange) throw noFile()
    return { entry, row, mayChange }
  }

  /** The person's role, even if they may read only single pages of the wiki. */
  async function enterAny(queries: Queries, actor: Actor | null, wikiId: string): Promise<Entry> {
    const entry = await findEntry(queries, actor, wikiId)
    requireOpen(entry)
    return entry
  }

  async function fileExists(queries: Queries, entry: Entry, actor: Actor, name: string): Promise<Problem> {
    const [row] = await select(queries).where(and(eq(files.wikiId, entry.wiki.id), eq(files.name, name), isNull(files.deletedAt)))
    const visible = row !== undefined && may(entry.role, 'view', entry.wiki.permissions, row)
    const mayReplace = visible && may(entry.role, 'upload', entry.wiki.permissions, row)
      && (may(entry.role, 'delete', entry.wiki.permissions, row) || await firstAuthor(queries, row.file.id) === actor.accountId)
    return new Problem('file-exists', mayReplace
      ? `There is already an image named ${name}. Replace it, or choose another name.`
      : `The name ${name} is taken. Choose another one.`, { field: 'name', details: { name, mayReplace } })
  }

  /** Adds a row to a file's history that points to data stored earlier. */
  async function addEvent(queries: Queries, actor: Actor, file: FileRow, source: VersionRow, kind: FileEventKind, change: Partial<FileRow> = {}): Promise<void> {
    const number = file.version + 1
    const { description, deletedAt } = { ...file, ...change }
    await queries.update(files).set({ version: number, ...change }).where(eq(files.id, file.id))
    await queries.insert(fileVersions).values({
      ...source, id: randomUUID(), number, kind, authorId: actor.accountId, description, deleted: deletedAt !== null, revertId: null, approvedBy: null,
      storedBytes: 0, createdAt: context.now(),
    })
  }

  return {
    /** Stores an image. If it has to wait for a moderator, `id` is that of the waiting change. */
    async upload(actor: Actor | null, wikiId: string, input: UploadInput): Promise<FileView & { waiting: boolean }> {
      const permitted = (queries: Queries) => (input.pageId ? enterPage(queries, actor, input.pageId, 'upload') : enter(queries, actor, wikiId, 'upload'))
      const entry = await permitted(db)
      const person = requireVerified(actor)
      if (entry.wiki.id !== wikiId) throw noFile()
      const description = checkLine('description', input.description, { min: 0, max: 500 })
      if (input.data.length > context.uploadLimit) {
        throw new Problem('file-too-large', `This file is too large. The limit is ${Math.floor(context.uploadLimit / 1_000_000)} MB.`, { field: 'file' })
      }
      await countChange(context, person, entry, 'upload')
      const image = await cleanImage(input.data)
      const name = imageName(input.name, image.type)
      if (!input.replace) await refuseTaken(db, entry, person, name)

      const path = `${wikiId}/${randomUUID()}`
      const paths = [path, copyPath(path)]
      const storedBytes = image.data.length + (image.copy?.data.length ?? 0)
      await db.insert(fileRemovals).values(paths.map((path) => ({ path, dueAt: later(context, HOUR) })))
      try {
        await store.write(path, image.data)
        if (image.copy) await store.write(copyPath(path), image.copy.data)
        const { id, waiting } = await db.transaction(async (tx) => {
          await holdPerson(tx, wikiId, person.accountId, 'change')
          const entry = await permitted(tx)
          // An image comes before its wiki, as it does when someone's work is reverted.
          await tx.select({ id: files.id }).from(files).where(and(eq(files.wikiId, wikiId), eq(files.name, name), isNull(files.deletedAt))).for('no key update')
          // Locked, so that several uploads at once cannot get past the limit.
          await tx.select({ id: wikis.id }).from(wikis).where(eq(wikis.id, wikiId)).for('no key update')
          const [used] = await tx.select({ bytes: sum(fileVersions.storedBytes) }).from(fileVersions).where(eq(fileVersions.wikiId, wikiId))
          if (Number(used?.bytes ?? 0) + await bytesWaiting(tx, wikiId) + storedBytes > context.wikiStorage) {
            throw new Problem('storage-full', 'This wiki has no space left for images. Ask the people who run this installation for more.', { field: 'file' })
          }
          const [existing] = await tx.select().from(files).where(and(eq(files.wikiId, wikiId), eq(files.name, name), isNull(files.deletedAt)))
          if (existing && !input.replace) throw await fileExists(tx, entry, person, name)
          if (existing) {
            const problem = await fileExists(tx, entry, person, name)
            if (!problem.details.mayReplace) refuse(actor, entry)
          }
          if (await waits(tx, entry, person.accountId)) {
            const id = await submitImage(context, tx, {
              wikiId, authorId: person.accountId, pageId: input.pageId, name, fileId: existing?.id ?? null, storedBytes,
              file: { description, path, type: image.type, width: image.width, height: image.height, pageWidth: image.copy?.width ?? null, pageHeight: image.copy?.height ?? null, bytes: image.data.length },
            }, input.replace)
            await tx.delete(fileRemovals).where(inArray(fileRemovals.path, paths))
            return { id, waiting: true }
          }
          const number = (existing?.version ?? 0) + 1
          const at = context.now()
          const [file] = existing
            ? await tx.update(files).set({ version: number, ...(description && { description }) }).where(eq(files.id, existing.id)).returning()
            : await tx.insert(files).values({ wikiId, pageId: input.pageId, name, description, version: number, createdAt: at }).returning()
          await tx.insert(fileVersions).values({
            wikiId, fileId: file!.id, number, kind: existing ? 'replace' : 'upload', authorId: person.accountId, path, description: file!.description, type: image.type,
            width: image.width, height: image.height, pageWidth: image.copy?.width, pageHeight: image.copy?.height, bytes: image.data.length, storedBytes, createdAt: at,
          })
          await tx.delete(fileRemovals).where(inArray(fileRemovals.path, paths))
          return { id: file!.id, waiting: false }
        })
        if (waiting) return { ...await showWaiting(id), waiting }
        const { entry: now, row } = await enterFile(db, actor, id)
        return { ...await show(now, actor, row), waiting }
      } catch (error) {
        await db.update(fileRemovals).set({ dueAt: context.now() }).where(inArray(fileRemovals.path, paths))
        throw error
      }
    },

    async list(actor: Actor | null, wikiId: string, filter: { pageId?: string; after?: string; deleted?: boolean }): Promise<{ files: FileView[]; next: string | null }> {
      const entry = await enter(db, actor, wikiId, 'view')
      if (filter.deleted && !can(entry.role, 'delete', entry.wiki.permissions)) return { files: [], next: null }
      const rows = await select().where(and(
        eq(files.wikiId, wikiId), visibleFiles(entry), filter.deleted ? isNotNull(files.deletedAt) : isNull(files.deletedAt),
        filter.pageId ? eq(files.pageId, filter.pageId) : undefined, filter.after ? isAfter(filter.after) : undefined,
      )).orderBy(asc(files.name), asc(files.id)).limit(LIST_SIZE + 1)
      const shown = rows.slice(0, LIST_SIZE)
      return {
        files: await Promise.all(shown.map((row) => show(entry, actor, row))),
        next: rows.length > LIST_SIZE ? `${shown.at(-1)!.file.name}/${shown.at(-1)!.file.id}` : null,
      }
    },

    async find(actor: Actor | null, wikiId: string, name: string): Promise<FileView> {
      const [row] = await select().where(and(eq(files.wikiId, wikiId), eq(files.name, imageName(name)), isNull(files.deletedAt)))
      if (!row) throw noFile()
      const { entry } = await enterFile(db, actor, row.file.id)
      return show(entry, actor, row)
    },

    async versions(actor: Actor | null, fileId: string): Promise<FileVersion[]> {
      const { entry, row } = await enterFile(db, actor, fileId)
      const rows = await db.select({ version: fileVersions, author: authorColumns }).from(fileVersions)
        .innerJoin(accounts, eq(accounts.id, fileVersions.authorId)).where(eq(fileVersions.fileId, fileId)).orderBy(desc(fileVersions.number)).limit(200)
      return Promise.all(rows.map(async ({ version, author }) => ({
        number: version.number, kind: version.kind, author: authorOf(author), at: version.createdAt, width: version.width, height: version.height,
        bytes: version.bytes, url: (await addresses(entry, { ...row, version })).url,
      })))
    },

    /** Shows an earlier version of an image again. */
    async restore(actor: Actor | null, fileId: string, number: number): Promise<void> {
      await changeFile(actor, fileId, async (tx, person, { file }) => {
        if (file.deletedAt) throw noFile()
        const [source] = Number.isInteger(number) && number > 0
          ? await tx.select().from(fileVersions).where(and(eq(fileVersions.fileId, fileId), eq(fileVersions.number, number))) : []
        if (!source) throw new Problem('no-revision', 'This image has no such version.')
        await addEvent(tx, person, file, source, 'restore')
      })
    },

    async delete(actor: Actor | null, fileId: string): Promise<void> {
      await changeFile(actor, fileId, async (tx, person, { file, version }) => {
        if (!file.deletedAt) await addEvent(tx, person, file, version, 'delete', { deletedAt: context.now() })
      })
    },

    async undelete(actor: Actor | null, fileId: string): Promise<void> {
      await changeFile(actor, fileId, async (tx, person, { file, version }) => {
        if (file.deletedAt) await addEvent(tx, person, file, version, 'undelete', { deletedAt: null })
      })
    },

    /**
     * Finds the images a page shows. Names that lead to nothing, or to something hidden, are left out. People also get
     * their own waiting images, unless they ask for what is `published`. With the ID of a waiting `change`, they get
     * those of its author instead.
     */
    async resolve(actor: Actor | null, wikiId: string, names: string[], { published, change }: { published?: boolean; change?: string } = {}): Promise<Map<string, { url: string; width: number; height: number }>> {
      const result = new Map<string, { url: string; width: number; height: number }>()
      if (names.length === 0) return result
      const entry = await enterAny(db, actor, wikiId)
      const stored = new Map(names.map((name) => [name, imageName(name)]))
      const rows = await select().where(and(
        eq(files.wikiId, wikiId), isNull(files.deletedAt), visibleFiles(entry),
        sql`${files.name} in (select jsonb_array_elements_text(${JSON.stringify([...new Set(stored.values())])}::text::jsonb))`,
      ))
      const found = new Map(await Promise.all(rows.map(async (row) => [row.file.name, {
        url: (await addresses(entry, row)).pageUrl, width: row.version.pageWidth ?? row.version.width, height: row.version.pageHeight ?? row.version.height,
      }] as const)))
      if (actor && !published) {
        for (const row of await waitingOf(entry, actor, change)) {
          const { pageUrl } = await ofWaiting(row)
          found.set(row.name, { url: pageUrl, width: row.file!.pageWidth ?? row.file!.width, height: row.file!.pageHeight ?? row.file!.height })
        }
      }
      for (const [name, clean] of stored) if (found.has(clean)) result.set(name, found.get(clean)!)
      return result
    },

    /** Opens stored data by the path in an address. Images that not everyone may see need the signature in the address. */
    async open(path: string, query: Signature): Promise<{ type: string; stream: Readable; public: boolean } | null> {
      if (path.startsWith('waiting/')) return openWaiting(path, query)
      const [, id, copy] = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/(page\/)?[^/]+$/.exec(path) ?? []
      if (!id) return null
      const [row] = await db.select({ file: files, version: fileVersions, wiki: wikis, page: pages, category: categories.overrides }).from(fileVersions)
        .innerJoin(files, eq(files.id, fileVersions.fileId)).innerJoin(wikis, eq(wikis.id, files.wikiId))
        .leftJoin(pages, eq(pages.id, files.pageId)).leftJoin(categories, categoryOfPage)
        .where(eq(fileVersions.id, id))
      if (!row || row.wiki.status === 'suspended' || (copy && !row.version.pageWidth)) return null
      const open = row.wiki.status === 'active' && !row.file.deletedAt && may('visitor', 'view', row.wiki.permissions as Permissions, row)
      if (!open && !await isSigned(path, query)) return null
      return read(row.version, Boolean(copy), open)
    },
  }

  async function read({ path, type }: Pick<VersionRow, 'path' | 'type'>, copy: boolean, open: boolean): Promise<{ type: string; stream: Readable; public: boolean } | null> {
    try {
      return { type: copy ? 'image/webp' : `image/${type}`, stream: await store.read(copy ? copyPath(path) : path), public: open }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
  }

  async function openWaiting(path: string, query: Signature) {
    const [, id, version, copy] = /^waiting\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/(\d{1,9})\/(page\/)?[^/]+$/.exec(path) ?? []
    if (!id || !await isSigned(path, query)) return null
    const [row] = await db.select({ file: waitingChanges.file, status: wikis.status }).from(waitingChanges).innerJoin(wikis, eq(wikis.id, waitingChanges.wikiId))
      .where(and(eq(waitingChanges.id, id), eq(waitingChanges.version, Number(version))))
    if (!row?.file || row.status === 'suspended' || (copy && !row.file.pageWidth)) return null
    return read(row.file, Boolean(copy), false)
  }

  /** The waiting images of a person, or of the author of a waiting change that the person may see. */
  async function waitingOf(entry: Entry, actor: Actor, change?: string) {
    const visible = visibleChanges(entry, actor)
    const find = (which: SQL) => db.select({ change: waitingChanges }).from(waitingChanges).leftJoin(pages, eq(pages.id, waitingChanges.pageId))
      .leftJoin(categories, categoryOfChange)
      .where(and(visible, which))
    const authorId = change ? (await find(eq(waitingChanges.id, change)))[0]?.change.authorId : actor.accountId
    return authorId ? (await find(and(eq(waitingChanges.authorId, authorId), waitingImage)!)).map(({ change }) => change) : []
  }

  async function showWaiting(id: string): Promise<FileView> {
    const [row] = await db.select({ change: waitingChanges, author: authorColumns, page: { id: pages.id, category: pages.category, name: pages.name } }).from(waitingChanges)
      .innerJoin(accounts, eq(accounts.id, waitingChanges.authorId)).leftJoin(pages, eq(pages.id, waitingChanges.pageId)).where(eq(waitingChanges.id, id))
    const { change, author, page } = row!
    const { description, width, height, bytes, type } = change.file!
    return {
      id, name: change.name, description, page, ...await ofWaiting(change), width, height, bytes, type, uploadedBy: authorOf(author), at: change.changedAt,
      deleted: false, can: { replace: true, delete: false },
    }
  }

  async function refuseTaken(queries: Queries, entry: Entry, actor: Actor, name: string): Promise<void> {
    const [taken] = await queries.select({ id: files.id }).from(files).where(and(eq(files.wikiId, entry.wiki.id), eq(files.name, name), isNull(files.deletedAt)))
    if (taken) throw await fileExists(queries, entry, actor, name)
  }

  async function changeFile(actor: Actor | null, fileId: string, change: (tx: Queries, person: Actor, row: Joined) => Promise<void>): Promise<void> {
    const { entry, row, mayChange } = await enterFile(db, actor, fileId)
    if (!mayChange) refuse(actor, entry)
    const person = requireVerified(actor)
    await countChange(context, person, entry)
    try {
      await db.transaction(async (tx) => {
        await holdPerson(tx, entry.wiki.id, person.accountId, 'change')
        const { entry: now, row, mayChange } = await enterFile(tx, actor, fileId, { lock: true })
        if (!mayChange) refuse(actor, now)
        await requireStanding(tx, now, person.accountId)
        await change(tx, person, row)
      })
    } catch (error) {
      if (violatedConstraint(error) !== 'files_name') throw error
      throw await fileExists(db, entry, person, row.file.name)
    }
  }
}
