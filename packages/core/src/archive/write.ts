import { createWriteStream } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { type Queries, schema } from '@wikistead/db'
import { openRegistry, type PageDocument } from '@wikistead/document'
import { serializeMarkup } from '@wikistead/markup'
import { eq, inArray, type SQL, sql } from 'drizzle-orm'
import { ZipFile } from 'yazl'
import { wikiUrl, type TransferContext } from '../context.ts'
import { Problem } from '../problem.ts'
import type { License } from '../wikis.ts'
import { createFileNames } from './file-names.ts'
import { type ArchiveContent, type ArchiveElement, type ArchiveElementVersion, type ArchiveImage, type ArchiveImageVersion, type ArchiveLogEntry, type ArchivePage, type ArchivePerson, type ArchiveRevision, type ArchiveTheme, type ArchiveThemeCss, type ArchiveThemeVersion, type ArchiveWiki, FORMAT } from './format.ts'

const { accounts, categories, fileVersions, members, wikis } = schema

/** How many rows are in memory at once. Pages can be long, so there are fewer of them. */
const ROWS = 500
const TEXTS = 25

export interface ArchiveOptions {
  progress?: (done: number, total: number) => void
  signal?: AbortSignal
}

const isoTime = (column: string) => sql.raw(`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`)
const address = (table: string) => sql.raw(`case when ${table}.category = '' then ${table}.name else ${table}.category || ':' || ${table}.name end`)
/** The pages of a wiki with their numbers in the archive. */
const numbered = (wikiId: string) => sql`(select *, row_number() over (order by created_at, id)::int as page from pages where wiki_id = ${wikiId})`

const numberedThemes = (wikiId: string) => sql`(select *, row_number() over (order by created_at, id)::int as theme from themes where wiki_id = ${wikiId})`

const numberedElements = (wikiId: string) => sql`(select *, row_number() over (order by created_at, id)::int as element from elements where wiki_id = ${wikiId})`

/** Writes a wiki to a file. What is in it is described in `docs/archive-format.md`. */
export async function writeArchive(context: TransferContext, wikiId: string, target: string, { progress = () => {}, signal }: ArchiveOptions = {}): Promise<void> {
  const zip = openZip(target, context.now())
  signal?.addEventListener('abort', zip.abort, { once: true })
  try {
    const count = { done: 0, total: 0 }
    const step = () => progress(++count.done, count.total)
    // Everything is read as it is at this moment, whatever people do meanwhile.
    const images = await context.db.transaction((tx) => writeRows(context, tx, wikiId, zip, step, (total) => { count.total = total }), { isolationLevel: 'repeatable read', accessMode: 'read only' })
    await zip.add('images.jsonl', await writeImages(context, images, zip, step))
    await zip.end()
    progress(count.total, count.total)
  } catch (error) {
    zip.abort()
    throw error
  } finally {
    signal?.removeEventListener('abort', zip.abort)
  }
}

async function writeRows(context: TransferContext, tx: Queries, wikiId: string, zip: Zip, step: () => void, setTotal: (total: number) => void): Promise<StoredImage[]> {
  const [wiki] = await tx.select().from(wikis).where(eq(wikis.id, wikiId))
  if (!wiki) throw new Problem('no-wiki', 'This wiki does not exist any more.')
  const [size] = await tx.execute<{ total: number }>(sql`select ((select count(*) from revisions where wiki_id = ${wikiId}) + (select count(distinct path) from file_versions where wiki_id = ${wikiId}))::int as total`)
  setTotal(size!.total)
  const people = new Map<string, number>()
  const person = (id: string): number => people.get(id) ?? (people.set(id, people.size + 1), people.size)
  const personOrNone = (id: string | null) => (id === null ? null : person(id))

  const from = wikiUrl(context, wiki.address)
  await zip.add('README.txt', [readme(wiki.name, from, context.now())])
  const rules = await tx.select().from(categories).where(eq(categories.wikiId, wikiId))
  const themeNumbers = new Map((await tx.execute<{ id: string; theme: number }>(sql`select t.id, t.theme from ${numberedThemes(wikiId)} t`)).map(({ id, theme }) => [id, theme]))
  await zip.add('wiki.json', [pretty({
    format: FORMAT, exportedAt: context.now().toISOString(), from, name: wiki.name, description: wiki.description,
    settings: { lettering: wiki.lettering, license: wiki.contentLicense, joinPolicy: wiki.joinPolicy, approvals: wiki.approvals, permissions: wiki.permissions },
    // A category with only a theme has no rules.
    categories: Object.fromEntries(rules.filter(({ overrides }) => Object.keys(overrides).length > 0).map(({ name, overrides }) => [name, overrides])),
    categoryThemes: Object.fromEntries(rules.flatMap(({ name, themeId }) => (themeId ? [[name, themeNumbers.get(themeId)!]] : []))),
    theme: themeNumbers.get(wiki.themeId!)!, menu: wiki.menu,
  } as ArchiveWiki)])

  const fileName = createFileNames()
  const texts = readRows<{ category: string; name: string; title: string; tags: string[]; document: PageDocument }>(tx, TEXTS, sql`
    select p.category, p.name, c.title, to_jsonb(c.tags) as tags, c.document from pages p join page_contents c on c.id = p.content_id
    where p.wiki_id = ${wikiId} and p.deleted_at is null and c.hidden_at is null order by p.category, p.name`)
  for await (const { category, name, title, tags, document } of texts) {
    const head = `---\ntitle: ${JSON.stringify(title)}\ntags: ${JSON.stringify(tags)}\n---\n\n`
    await zip.add(fileName(['pages', ...(category ? [category] : [])], name, '.md'), [head + serializeMarkup(document, openRegistry)])
  }

  await zip.add('themes.jsonl', readThemes(tx, wikiId, personOrNone))
  await zip.add('theme-css.jsonl', readRows<ArchiveThemeCss & Record<string, unknown>>(tx, TEXTS, sql`
    select t.theme, v.number as version, v.css from ${numberedThemes(wikiId)} t join theme_versions v on v.theme_id = t.id where v.css <> '' order by t.theme, v.number`))
  await zip.add('elements.jsonl', readRows<ArchiveElement & Record<string, unknown>>(tx, ROWS, sql`
    select e.element, e.name, coalesce((select jsonb_agg(n.name order by n.name) from element_names n where n.element_id = e.id), '[]') as "formerNames", ${isoTime('e.deleted_at')} as "deletedAt"
    from ${numberedElements(wikiId)} e order by e.element`))
  await zip.add('element-versions.jsonl', readElementVersions(tx, wikiId, personOrNone))
  await zip.add('pages.jsonl', readRows<ArchivePage & Record<string, unknown>>(tx, ROWS, sql`
    select p.page, ${address('p')} as address, coalesce((select jsonb_agg(${address('r')} order by r.category, r.name) from redirects r where r.page_id = p.id), '[]') as "oldAddresses",
      p.overrides, ${isoTime('p.deleted_at')} as "deletedAt" from ${numbered(wikiId)} p order by p.page`))
  await zip.add('history.jsonl', readHistory(tx, wikiId, person, personOrNone, step))
  await zip.add('log.jsonl', readLog(tx, wikiId, personOrNone))
  const images = await readImages(tx, wikiId, person, personOrNone)

  // People come last, because only now it is known who has to be there.
  for (const { id } of await tx.select({ id: members.accountId }).from(members).where(sql`${members.wikiId} = ${wikiId} and ${members.role} <> 'member'`)) person(id)
  for (const { id } of await tx.select({ id: accounts.id }).from(accounts).where(sql`${accounts.importedInto} = ${wikiId} and ${accounts.importedRole} <> 'member'`).orderBy(accounts.username)) person(id)
  await zip.add('people.json', [pretty(await readPeople(tx, wikiId, people))])
  return images
}

async function* readThemes(tx: Queries, wikiId: string, personOrNone: (id: string | null) => number | null): AsyncGenerator<ArchiveTheme> {
  type Row = Omit<ArchiveTheme, 'versions'> & { versions: (Omit<ArchiveThemeVersion, 'by'> & { by: string | null })[] }
  const rows = readRows<Row>(tx, 1, sql`
    select t.theme, t.name, t.admins_only as "adminsOnly",
      (select jsonb_agg(jsonb_build_object('number', v.number, 'by', v.author_id, 'at', ${isoTime('v.created_at')}, 'note', v.note, 'values', v."values") order by v.number) from theme_versions v where v.theme_id = t.id) as versions
    from ${numberedThemes(wikiId)} t order by t.theme`)
  for await (const { theme, name, adminsOnly, versions } of rows) yield { theme, name, adminsOnly, versions: versions.map(({ number, by, at, note, values }) => ({ number, by: personOrNone(by), at, note, values })) }
}

async function* readElementVersions(tx: Queries, wikiId: string, personOrNone: (id: string | null) => number | null): AsyncGenerator<ArchiveElementVersion> {
  const rows = readRows<Omit<ArchiveElementVersion, 'by'> & { by: string | null }>(tx, TEXTS, sql`
    select e.element, v.number, v.author_id as by, ${isoTime('v.created_at')} as at, v.note, v.label, v.about, v.fields, v.document, v.css
    from ${numberedElements(wikiId)} e join element_versions v on v.element_id = e.id order by e.element, v.number`)
  for await (const { element, number, by, ...rest } of rows) yield { element, number, by: personOrNone(by), ...rest }
}

async function* readHistory(tx: Queries, wikiId: string, person: (id: string) => number, personOrNone: (id: string | null) => number | null, step: () => void): AsyncGenerator<ArchiveRevision> {
  type Row = Omit<ArchiveRevision, 'by' | 'approvedBy' | 'content'> & { first: number; by: string; approvedBy: string | null; title: string; tags: string[]; theme: number | null; document: PageDocument; license: License; hidden: boolean }
  const rows = readRows<Row>(tx, TEXTS, sql`
    select r.page, r.number, r.kind, ${address('r')} as address, r.author_id as by, r.approved_by as "approvedBy", ${isoTime('r.created_at')} as at, r.summary,
      r.summary_hidden_at is not null as "summaryHidden", r.restored_from as "restoredFrom", r.deleted, r.first,
      c.title, to_jsonb(c.tags) as tags, t.theme, case when r.first = r.number then c.document end as document, c.license, c.hidden_at is not null as hidden
    from (select r.*, p.page, min(r.number) over (partition by r.page_id, r.content_id) as first from revisions r join ${numbered(wikiId)} p on p.id = r.page_id where r.wiki_id = ${wikiId}) r
    join page_contents c on c.id = r.content_id left join ${numberedThemes(wikiId)} t on t.id = c.theme_id order by r.page, r.number`)
  for await (const { first, by, approvedBy, title, tags, theme, document, license, hidden, ...row } of rows) {
    const { page, number, kind, address, ...rest } = row
    yield {
      page, number, kind, address, by: person(by), approvedBy: personOrNone(approvedBy), ...rest,
      content: first < number ? { sameAs: first } : { title, tags, theme, document, license, hidden } satisfies ArchiveContent,
    }
    step()
  }
}

async function* readLog(tx: Queries, wikiId: string, personOrNone: (id: string | null) => number | null): AsyncGenerator<ArchiveLogEntry> {
  type Row = Omit<ArchiveLogEntry, 'by' | 'target' | 'page'> & { by: string | null; target: string | null; page: number | null }
  const rows = readRows<Row>(tx, ROWS, sql`
    select ${isoTime('l.created_at')} as at, l.action, l.actor_id as by, l.target_id as target, p.page, l.details
    from moderation_log l left join ${numbered(wikiId)} p on p.id::text = l.details->>'pageId' where l.wiki_id = ${wikiId} order by l.created_at, l.id`)
  for await (const { at, action, by, target, page, details: { operator, pageId, revertId: _, imported: __, ...details } } of rows) {
    yield { at, action, by: operator === true ? 'operator' : personOrNone(by), target: personOrNone(target), page: page ?? (pageId === undefined ? null : 'removed'), details }
  }
}

/** Accounts by their number. Names of deleted accounts are not known to anyone. */
async function readPeople(tx: Queries, wikiId: string, people: Map<string, number>): Promise<ArchivePerson[]> {
  const ids = [...people.keys()]
  const found: ArchivePerson[] = []
  for (let start = 0; start < ids.length; start += ROWS) {
    const rows = await tx.select({ account: accounts, role: members.role }).from(accounts)
      .leftJoin(members, sql`${members.accountId} = ${accounts.id} and ${members.wikiId} = ${wikiId}`).where(inArray(accounts.id, ids.slice(start, start + ROWS)))
    for (const { account, role } of rows) {
      const name = account.importedInto ? account.importedName : account.deletedAt ? null : account.username
      found.push({ person: people.get(account.id)!, name, role: account.importedInto ? account.importedRole : role })
    }
  }
  return found.sort((a, b) => a.person - b.person)
}

interface StoredImage extends ArchiveImage {
  /** Where the data of its versions is stored, by the name it gets in the archive. */
  stored: Map<string, { path: string; bytes: number }>
}

async function readImages(tx: Queries, wikiId: string, person: (id: string) => number, personOrNone: (id: string | null) => number | null): Promise<StoredImage[]> {
  type Version = Omit<ArchiveImageVersion, 'by' | 'approvedBy' | 'file'> & { by: string; approvedBy: string | null; path: string; type: string; bytes: number }
  type Row = Omit<ArchiveImage, 'versions'> & { versions: Version[] }
  const fileName = createFileNames()
  const images: StoredImage[] = []
  const rows = readRows<Row>(tx, ROWS, sql`
    select row_number() over (order by f.created_at, f.id)::int as image, f.name, f.description, p.page, ${isoTime('f.deleted_at')} as "deletedAt",
      (select jsonb_agg(jsonb_build_object('number', v.number, 'kind', v.kind, 'by', v.author_id, 'approvedBy', v.approved_by, 'at', ${isoTime('v.created_at')},
        'description', v.description, 'deleted', v.deleted, 'path', v.path, 'type', v.type, 'bytes', v.bytes) order by v.number) from file_versions v where v.file_id = f.id) as versions
    from files f left join ${numbered(wikiId)} p on p.id = f.page_id where f.wiki_id = ${wikiId} order by f.created_at, f.id`)
  for await (const { versions, ...image } of rows) {
    const current = image.deletedAt ? null : versions.at(-1)!.path
    const firsts = new Map<string, number>()
    const stored: StoredImage['stored'] = new Map()
    images.push({
      ...image, stored,
      versions: versions.map(({ number, kind, by, approvedBy, at, description, deleted, path, type, bytes }) => {
        const first = firsts.get(path)
        let file: ArchiveImageVersion['file'] = { sameAs: first! }
        if (first === undefined) {
          firsts.set(path, number)
          const dot = image.name.lastIndexOf('.')
          file = path === current ? fileName(['images'], image.name.slice(0, dot), image.name.slice(dot)) : `image-versions/${image.image}-${number}.${type === 'jpeg' ? 'jpg' : type}`
          stored.set(file, { path, bytes })
        }
        return { number, kind, by: person(by), approvedBy: personOrNone(approvedBy), at, description, deleted, file }
      }),
    })
  }
  return images
}

/** Adds the data of images. Those that were removed for good meanwhile are left out. */
async function writeImages({ db, files }: TransferContext, images: StoredImage[], zip: Zip, step: () => void): Promise<ArchiveImage[]> {
  const kept: ArchiveImage[] = []
  for (const { stored, ...image } of images) {
    let gone = false
    for (const [name, { path, bytes }] of stored) {
      const data = gone ? null : await files.read(path).catch(async (error) => {
        if (error.code !== 'ENOENT') throw error
        const rows = await db.select({ id: fileVersions.id }).from(fileVersions).where(eq(fileVersions.path, path)).limit(1)
        if (rows.length > 0) throw new Problem('image-missing', `The image ${image.name} is missing in the storage of this installation. Delete it for good or upload it again, then start another export.`)
        return null
      })
      if (data) await zip.add(name, data, { compress: false, size: bytes })
      else gone = true
      step()
    }
    if (!gone) kept.push(image)
  }
  return kept
}

/** Reads the result of a query in groups. Only works inside a transaction. */
async function* readRows<Row extends object>(tx: Queries, size: number, query: SQL): AsyncGenerator<Row> {
  const name = sql.identifier(`archive_${++cursors}`)
  await tx.execute(sql`declare ${name} no scroll cursor for ${query}`)
  for (;;) {
    const rows = await tx.execute<Row & Record<string, unknown>>(sql`fetch ${sql.raw(String(size))} from ${name}`)
    yield* rows as unknown as Row[]
    if (rows.length < size) break
  }
  await tx.execute(sql`close ${name}`)
}
let cursors = 0

interface Zip {
  /** Adds a file. Objects become lines of JSON. Waits until everything was read. */
  add(name: string, content: Iterable<string | object> | AsyncIterable<string | object> | Readable, options?: { compress?: boolean; size?: number }): Promise<void>
  end(): Promise<void>
  abort(): void
}

function openZip(target: string, mtime: Date): Zip {
  const zip = new ZipFile()
  const stop = new AbortController()
  const written = pipeline(zip.outputStream, createWriteStream(target), { signal: stop.signal })
  const failed = new Promise<never>((_, reject) => {
    zip.on('error', reject)
    written.catch(reject)
  })
  failed.catch(() => {})
  return {
    async add(name, content, options = {}) {
      const stream = content instanceof Readable ? content : Readable.from(toBytes(content))
      const read = new Promise<void>((resolve, reject) => stream.once('end', resolve).once('error', reject))
      zip.addReadStreamLazy(name, { mtime, mode: 0o100644, ...options }, (give) => give(null, stream))
      await Promise.race([read, failed]).finally(() => stream.destroy())
    },
    async end() {
      zip.end()
      await Promise.race([written, failed])
    },
    abort: () => stop.abort(),
  }
}

async function* toBytes(content: Iterable<string | object> | AsyncIterable<string | object>): AsyncGenerator<Buffer> {
  for await (const part of content) yield Buffer.from(typeof part === 'string' ? part : `${JSON.stringify(part)}\n`)
}

const pretty = (value: ArchiveWiki | ArchivePerson[]) => `${JSON.stringify(value, null, 2)}\n`

const readme = (name: string, from: string, at: Date) => `${name}
${from}

This is a copy of the whole wiki, made on ${new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(at)} with WikiStead.

Be careful who you give it to. It also contains what readers of the wiki could not see: pages that only some people may open, pages and images that were deleted, and texts and edit summaries that moderators have hidden. The names of everyone who wrote something are in it, and the log of what moderators did.

pages/              The current text of each page. Any text editor can open these files.
images/             The current images.
image-versions/     Earlier versions of images, and images that were deleted.

The other files are for programs. They contain every version of every page. You can restore the wiki from this archive on any website that runs WikiStead. To do that, upload it as it is, without unpacking it.

The archive has no email addresses and no passwords. Changes that were waiting for approval, reports, invitations and blocks are not in it.
`
