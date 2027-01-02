import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { type Queries, schema } from '@wikistead/db'
import { namesIn } from '@wikistead/elements'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { writeLog } from '../access.ts'
import { DAY, later } from '../context.ts'
import { imageName } from '../content.ts'
import { copyPath, discardFiles } from '../file-removal.ts'
import { type CleanImage, keepImage } from '../images.ts'
import { parsePageName } from '../page-names.ts'
import type { Overrides } from '../permissions.ts'
import { Problem } from '../problem.ts'
import { requireSpace } from '../room.ts'
import { fillWords } from '../search.ts'
import { addFirstTheme } from '../themes.ts'
import type { Job, Outcome } from '../transfer-jobs.ts'
import { flawed, MOST_FLAWS } from './flaws.ts'
import type { ArchiveElement, ArchiveImage, ArchivePage } from './format.ts'
import { type Archive, limitsOf, openArchive } from './read.ts'
import { get } from './values.ts'

const { accounts, categories, elementNames, elements, elementVersions, fileRemovals, files, fileVersions, moderationLog, pageContents, pages, redirects, revisions, themes, themeVersions, wikis } = schema

/** How much goes into the database at once. */
const ROWS = 500
const TEXT = 4_000_000
const IMAGES_AT_ONCE = 2

/** Restores the wiki in an archive. Nobody can open it before all of it is there. */
export async function runRestore(job: Job): Promise<Outcome> {
  const { context, row, folder, signal } = job
  const wikiId = row.wikiId
  if (!wikiId || !row.path) throw new Problem('no-wiki', 'This wiki does not exist any more.')
  requireSpace(row.bytes!, await job.room(), 'to read this archive')
  await job.guarded((tx) => empty(job, tx, wikiId))
  const path = join(folder, 'archive.zip')
  await pipeline(await context.files.read(row.path), createWriteStream(path), { signal })
  const archive = await openArchive(path, limitsOf(context))
  try {
    const { text, bytes } = archive.totals
    // Short entries take up more in the database than in the archive. Large images are also stored in a smaller copy.
    requireSpace(text * 3 + (await context.files.free() === null ? 0 : bytes * 1.5), await job.room(), 'for everything in this archive')
    const count = { done: 0, total: archive.totals.revisions + archive.totals.images }
    const step = (steps: number) => { count.done += steps; job.progress(count.done, count.total) }
    step(0)
    const people = await writePeople(job, wikiId, archive)
    const themeIds = await writeThemes(job, wikiId, archive, people)
    await writeElements(job, wikiId, archive, people)
    const pageIds = await writePages(job, wikiId, archive, people, themeIds, step)
    await writeImages(job, wikiId, archive, people, pageIds, step)
    await writeLogEntries(job, wikiId, archive, people, pageIds)
    await fillWords(context, wikiId)
  } finally {
    await archive.close()
  }
  const { name, description, settings, menu, from, exportedAt } = archive.wiki
  return {
    change: {},
    async settle(tx) {
      const [person] = row.accountId ? await tx.select({ isOperator: accounts.isOperator }).from(accounts).where(eq(accounts.id, row.accountId)) : []
      const { license, ...rest } = settings
      const [wiki] = await tx.update(wikis).set({
        ...rest, menu, name: sql`coalesce(nullif(${wikis.name}, ''), ${name})`, description, contentLicense: license, status: context.approveWikis && !person?.isOperator ? 'pending' : 'active', restoredAt: context.now(),
      }).where(eq(wikis.id, wikiId)).returning({ name: wikis.name })
      await writeLog(tx, { wikiId, actor: person ? { accountId: row.accountId! } : null, action: 'restored', details: { from, exported: exportedAt }, at: context.now() })
      return { name: wiki!.name }
    },
  }
}

/** Removes what an earlier attempt has left. */
async function empty({ context }: Job, tx: Queries, wikiId: string): Promise<void> {
  await discardFiles(context, tx, eq(files.wikiId, wikiId))
  await tx.delete(moderationLog).where(eq(moderationLog.wikiId, wikiId))
  await tx.delete(files).where(eq(files.wikiId, wikiId))
  await tx.delete(pages).where(eq(pages.wikiId, wikiId))
  await tx.delete(categories).where(eq(categories.wikiId, wikiId))
  // Those of a new wiki, or those of an earlier attempt, whose authors are removed next.
  await tx.delete(themes).where(eq(themes.wikiId, wikiId))
  await tx.delete(elements).where(eq(elements.wikiId, wikiId))
  await tx.delete(accounts).where(eq(accounts.importedInto, wikiId))
}

/** Makes ids that sort in the order they were made, for rows that share a time. */
function createIds(): () => string {
  let count = 0
  return () => (++count).toString(16).padStart(8, '0') + randomUUID().slice(8)
}

/** The id for what a version of a page contains. */
const contentIdOf = (pageId: string, number: number) => number.toString(16).padStart(8, '0') + pageId.slice(8)

/** Authors are accounts nobody can sign in to. Their usernames say nothing, so that they never meet those of others. */
async function writePeople({ context, guarded }: Job, wikiId: string, { people }: Archive): Promise<string[]> {
  const rows = people.map(({ name, role }) => ({
    id: randomUUID() as string, username: `imported-${randomUUID().replaceAll('-', '').slice(0, 16)}`, email: '', passwordHash: '', createdAt: context.now(), deletedAt: context.now(), importedInto: wikiId, importedName: name, importedRole: role,
  }))
  for (let start = 0; start < rows.length; start += ROWS) await guarded((tx) => tx.insert(accounts).values(rows.slice(start, start + ROWS)))
  return rows.map(({ id }) => id)
}

const dateOf = (time: string | null) => (time === null ? null : new Date(time))
const atOf = (people: string[], number: number | null) => (number === null ? null : people[number - 1]!)

/** Adds the themes and returns their ids. An archive from before there were themes gets the one every wiki starts with. */
async function writeThemes({ context, guarded }: Job, wikiId: string, archive: Archive, people: string[]): Promise<string[]> {
  const ids: string[] = []
  const newId = createIds()
  for await (const { name, adminsOnly, versions } of archive.themes()) {
    const id = newId()
    const rows = versions.map(({ number, by, at, note, values }) => ({ id: newId(), themeId: id, number, values, note, authorId: atOf(people, by), createdAt: new Date(at) }))
    await guarded(async (tx) => {
      await tx.insert(themes).values({ id, wikiId, name, adminsOnly, versionId: rows.at(-1)!.id, createdAt: rows[0]!.createdAt })
      for (let start = 0; start < rows.length; start += ROWS) await tx.insert(themeVersions).values(rows.slice(start, start + ROWS))
    })
    ids.push(id)
  }
  for await (const { theme, version, css } of archive.css()) {
    await guarded((tx) => tx.update(themeVersions).set({ css }).where(and(eq(themeVersions.themeId, atOf(ids, theme)!), eq(themeVersions.number, version))))
  }
  const { theme } = archive.wiki
  await guarded(async (tx) => {
    if (theme === null) await addFirstTheme(context, tx, wikiId)
    else await tx.update(wikis).set({ themeId: atOf(ids, theme) }).where(eq(wikis.id, wikiId))
  })
  return ids
}

async function writeElements({ guarded }: Job, wikiId: string, archive: Archive, people: string[]): Promise<void> {
  const newId = createIds()
  const list = archive.elements()
  let row: typeof elements.$inferInsert | null = null
  let last = 0
  for await (const { element, by, at, ...version } of archive.elementVersions()) {
    const [id, createdAt] = [newId(), new Date(at)]
    await guarded(async (tx) => {
      if (element !== last) {
        const { name, formerNames, deletedAt } = (await list.next()).value as ArchiveElement
        row = { id: newId(), wikiId, name, versionId: id, deletedAt: dateOf(deletedAt), createdAt }
        last = element
        await tx.insert(elements).values(row)
        for (let start = 0; start < formerNames.length; start += ROWS) await tx.insert(elementNames).values(formerNames.slice(start, start + ROWS).map((name) => ({ wikiId, name, elementId: row!.id! })))
      } else await tx.update(elements).set({ versionId: id }).where(eq(elements.id, row!.id!))
      await tx.insert(elementVersions).values({ ...version, id, elementId: row!.id!, uses: namesIn(version.document), authorId: atOf(people, by), createdAt })
    })
  }
  await list.return(undefined)
}

async function writePages({ context, guarded }: Job, wikiId: string, archive: Archive, people: string[], themeIds: string[], step: (steps: number) => void): Promise<string[]> {
  const { categories: overrides, categoryThemes } = archive.wiki
  const rules = [...new Set([...Object.keys(overrides), ...Object.keys(categoryThemes)])].map((name) => ({ wikiId, name, overrides: (get(overrides, name) ?? {}) as Overrides, themeId: atOf(themeIds, (get(categoryThemes, name) ?? null) as number | null) }))
  for (let start = 0; start < rules.length; start += ROWS) await guarded((tx) => tx.insert(categories).values(rules.slice(start, start + ROWS)))

  const ids: string[] = []
  const newId = createIds()
  type PageValues = typeof pages.$inferInsert
  let batch = { pages: new Map<string, PageValues>(), contents: [] as (typeof pageContents.$inferInsert)[], revisions: [] as (typeof revisions.$inferInsert)[], redirects: [] as (typeof redirects.$inferInsert)[], text: 0 }
  const flush = async () => {
    const { contents, revisions: numbers, redirects: old } = batch
    if (numbers.length === 0) return
    const changed = [...batch.pages.values()]
    await guarded(async (tx) => {
      // A page with many versions comes up in several groups.
      await tx.insert(pages).values(changed).onConflictDoUpdate({ target: pages.id, set: { contentId: sql`excluded.content_id`, revision: sql`excluded.revision`, changedAt: sql`excluded.changed_at` } })
      if (contents.length > 0) await tx.insert(pageContents).values(contents)
      await tx.insert(revisions).values(numbers)
      for (let start = 0; start < old.length; start += ROWS) await tx.insert(redirects).values(old.slice(start, start + ROWS))
    })
    step(numbers.length)
    batch = { pages: new Map(), contents: [], revisions: [], redirects: [], text: 0 }
  }

  const list = archive.pages()
  let page: ArchivePage | null = null
  let values: PageValues | null = null
  for await (const revision of archive.history()) {
    const at = new Date(revision.at)
    if (revision.page !== page?.page) {
      page = (await list.next()).value as ArchivePage
      const id = newId()
      ids.push(id)
      values = {
        id, wikiId, ...parsePageName(page.address)!, contentId: id, revision: 0, overrides: page.overrides, deletedAt: dateOf(page.deletedAt), createdAt: at, changedAt: at,
      }
      for (const address of page.oldAddresses) batch.redirects.push({ wikiId, pageId: id, ...parsePageName(address)! })
    }
    const { number, content, kind, summary, deleted, restoredFrom } = revision
    // Made from the number, because a list of them all could fill the memory.
    const contentId = contentIdOf(values!.id!, 'sameAs' in content ? content.sameAs : number)
    if (!('sameAs' in content)) {
      const { title, tags, theme, document, license, hidden } = content
      batch.contents.push({ id: contentId, pageId: values!.id!, title, tags, themeId: atOf(themeIds, theme), document, license, hiddenAt: hidden ? context.now() : null })
      batch.text += JSON.stringify(document).length
    }
    Object.assign(values!, { contentId, revision: number, changedAt: at })
    batch.pages.set(values!.id!, values!)
    batch.revisions.push({
      id: newId(), wikiId, pageId: values!.id!, number, kind, contentId, ...parsePageName(revision.address)!, authorId: atOf(people, revision.by)!, approvedBy: atOf(people, revision.approvedBy),
      summary, summaryHiddenAt: revision.summaryHidden ? context.now() : null, restoredFrom, deleted, createdAt: at,
    })
    if (batch.revisions.length >= ROWS || batch.text >= TEXT) await flush()
  }
  await flush()
  await list.return(undefined)
  return ids
}

async function writeImages(job: Job, wikiId: string, archive: Archive, people: string[], pageIds: string[], step: (steps: number) => void): Promise<void> {
  const { context, guarded, signal } = job
  const flaws: string[] = []
  const newId = createIds()
  let space = 0

  async function readImage(file: string, name: string): Promise<CleanImage | null> {
    const report = (message: string) => { if (flaws.length < MOST_FLAWS) flaws.push(`${file}: ${message}`) }
    try {
      const image = await keepImage(await archive.image(file))
      if (imageName(name, image.type) === name) return image
      report('The name does not fit this kind of image.')
    } catch (error) {
      if (!(error instanceof Problem) || error.code === 'archive-invalid') throw error
      report(error.message)
    }
    return null
  }

  async function writeImage(id: string, { name, description, page, deletedAt, versions }: ArchiveImage): Promise<void> {
    const rows: (typeof fileVersions.$inferInsert)[] = []
    const paths: string[] = []
    for (const { number, kind, by, approvedBy, at, description, deleted, file } of versions) {
      signal.throwIfAborted()
      const about = { id: newId(), wikiId, fileId: id, number, kind, authorId: atOf(people, by)!, approvedBy: atOf(people, approvedBy), description, deleted, createdAt: new Date(at) }
      if (typeof file !== 'string') {
        const first = rows[file.sameAs - 1]
        if (first) rows.push({ ...first, ...about, storedBytes: 0 })
        continue
      }
      const image = await readImage(file, name)
      step(1)
      // The others are still looked at, so that people hear about all of them at once.
      if (!image || flaws.length > 0) continue
      const { data, copy, type, width, height } = image
      const storedBytes = data.length + (copy?.data.length ?? 0)
      space += storedBytes
      if (space > context.wikiStorage) throw new Problem('archive-too-large', `The images need more space than a wiki has here. The limit is ${Math.floor(context.wikiStorage / 1_000_000)} MB.`)
      const path = `${wikiId}/${randomUUID()}`
      const mine = copy ? [path, copyPath(path)] : [path]
      // Listed for removal first. The list is cleared once the image is known.
      await context.db.insert(fileRemovals).values(mine.map((path) => ({ path, dueAt: later(context, DAY) })))
      paths.push(...mine)
      await context.files.write(path, data)
      if (copy) await context.files.write(copyPath(path), copy.data)
      rows.push({ ...about, path, type, width, height, pageWidth: copy?.width, pageHeight: copy?.height, bytes: data.length, storedBytes })
    }
    if (flaws.length > 0) return
    await guarded(async (tx) => {
      await tx.insert(files).values({ id, wikiId, pageId: atOf(pageIds, page), name, description, version: versions.length, deletedAt: dateOf(deletedAt), createdAt: new Date(versions[0]!.at) })
      for (let start = 0; start < rows.length; start += ROWS) await tx.insert(fileVersions).values(rows.slice(start, start + ROWS))
      for (let start = 0; start < paths.length; start += ROWS) await tx.delete(fileRemovals).where(inArray(fileRemovals.path, paths.slice(start, start + ROWS)))
    })
  }

  const images = archive.images()
  const nextImageId = createIds()
  const work = async () => {
    for (let next = await images.next(); !next.done; next = await images.next()) await writeImage(nextImageId(), next.value)
  }
  const results = await Promise.allSettled(Array.from({ length: IMAGES_AT_ONCE }, () => work().catch(async (error) => { await images.return(undefined); throw error })))
  for (const result of results) if (result.status === 'rejected') throw result.reason
  if (flaws.length > 0) throw flawed(flaws)
}

async function writeLogEntries({ guarded }: Job, wikiId: string, archive: Archive, people: string[], pageIds: string[]): Promise<void> {
  const newId = createIds()
  let rows: (typeof moderationLog.$inferInsert)[] = []
  const flush = async () => {
    const values = rows
    rows = []
    if (values.length > 0) await guarded((tx) => tx.insert(moderationLog).values(values))
  }
  for await (const { at, action, by, target, page, details } of archive.log()) {
    rows.push({
      id: newId(), wikiId, createdAt: new Date(at), action, actorId: by === 'operator' ? null : atOf(people, by), targetId: atOf(people, target),
      details: {
        ...details, imported: true, ...(by === 'operator' && { operator: true }),
        // Entries about pages that are gone are only for owners. An id that leads nowhere says so.
        ...(page !== null && { pageId: page === 'removed' ? randomUUID() : pageIds[page - 1]! }),
      },
    })
    if (rows.length === ROWS) await flush()
  }
  await flush()
}
