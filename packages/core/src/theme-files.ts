import { randomUUID } from 'node:crypto'
import type { Readable } from 'node:stream'
import { buffer } from 'node:stream/consumers'
import { type Queries, schema } from '@wikistead/db'
import { changedParts, type CssProblem, type ImagePlace, renameImages, type ThemeContent, themeSettings } from '@wikistead/theme'
import { and, eq, inArray, isNull, sum } from 'drizzle-orm'
import { ZipFile } from 'yazl'
import { type Entry, enter, holdPerson, requireVerified, writeLog } from './access.ts'
import { Flaw, Oversize } from './archive/flaws.ts'
import { unzip } from './archive/unzip.ts'
import { imageName } from './content.ts'
import { type Actor, type Context, HOUR, later } from './context.ts'
import { copyPath } from './file-removal.ts'
import { visibleFiles } from './files.ts'
import type { Heavy } from './heavy.ts'
import { type CleanImage, keepImage } from './images.ts'
import { checkLine } from './names.ts'
import { categoryOfPage } from './page-access.ts'
import { suggestPageName } from './page-names.ts'
import type { Permissions } from './permissions.ts'
import { Problem, violatedConstraint } from './problem.ts'
import { countAttempt } from './rate-limits.ts'
import { checkThemeContent, firstSave, type ImageState, imagesIn } from './theme-drafts.ts'
import { checkThemeName, findTheme, insertTheme, MOST_THEME_NAME, MOST_THEMES, nameTaken, themeLimit } from './themes.ts'
import { bytesWaiting } from './waiting.ts'

const { categories, fileRemovals, files, fileVersions, pages, themeDrafts, themes, themeVersions } = schema

/** The format of theme files. A file with a higher one comes from a later version of WikiStead. */
const FORMAT = 1
const MOST_IMAGES = 30
export const MOST_FILE_BYTES = 50_000_000
/** Bytes of `theme.json`. CSS gets longer when it is written as JSON. */
const MOST_TEXT = 1_000_000
const IMAGE = /^images\/([^/]{1,300})$/
/** How many images of the same size are compared with a new one. */
const MOST_ALIKE = 20

/** What a file of a theme has in it. */
export interface ThemeFile {
  name: string
  images: string[]
  /** Images that it leaves out, because readers do not see them either. */
  left: { name: string; state: Exclude<ImageState, 'ok'> }[]
  bytes: number
  /** Whether the person has changes that are not in it. */
  draft: boolean
}

interface ThemeText {
  name: string
  values: unknown
  css: unknown
  images: Record<string, unknown>
}

interface NewImage {
  /** The name in the theme file, and the image that it became. */
  name: string
  image: Omit<CleanImage, 'data' | 'copy'> & { bytes: number; storedBytes: number; pageWidth: number | null; pageHeight: number | null }
  path: string
  description: string
}

/** Everything of a theme file once it was checked. */
interface Opened {
  title: string
  /** Whether someone typed the name, so that it must not become another one. */
  typed: boolean
  content: ThemeContent
  places: ImagePlace[]
  /** Images the wiki already has, by their name in the file. */
  here: Map<string, string>
  added: NewImage[]
  paths: string[]
}

const README = `This is a theme for a wiki on a website that runs WikiStead.

To use it, open the themes of your wiki, choose "Open a theme file" and send this file as it is, without unpacking it. It becomes a draft that only you see until you publish it.

theme.json has the settings and the CSS of the theme. images/ has the images that it uses. Before you give this file to others, make sure that you may share them.
`

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const invalidFile = (reason: string) => new Problem('theme-file-invalid', `This theme file cannot be opened. ${reason}`, { field: 'file' })

/** Turns what is wrong with a file into something for people. Other errors stay as they are. */
function explain(error: unknown, part?: string): unknown {
  if (error instanceof Flaw || error instanceof Oversize) return invalidFile(error.message)
  if (error instanceof Problem && part && error.code !== 'busy') return invalidFile(`${part}: ${error.message}`)
  return error
}

/** Everyone who can see the wiki sees at least as much as this. */
const readerOf = (entry: Entry): Entry => ({ ...entry, role: (entry.wiki.permissions as Permissions).view, block: null })

/** Themes as files, for taking them to another wiki. */
export function createThemeFiles(context: Context, heavy: Heavy) {
  const { db, files: store } = context

  /** The version of a theme that readers see, and its images. */
  async function collect(actor: Actor | null, wikiId: string, themeId: string) {
    const entry = await enter(db, actor, wikiId, 'manage')
    const theme = await findTheme(db, wikiId, themeId)
    const [version] = await db.select().from(themeVersions).where(eq(themeVersions.id, theme.versionId))
    const { values, css } = version!
    const named = [...new Set([...imagesIn(values as never), ...(css === '' ? [] : await heavy.images(css)).map(({ name }) => name)].map((name) => imageName(name)))].sort()
    const find = (who: Entry | null) => named.length === 0 ? [] : db.select({ name: files.name, description: files.description, path: fileVersions.path, bytes: fileVersions.bytes }).from(files)
      .innerJoin(fileVersions, and(eq(fileVersions.fileId, files.id), eq(fileVersions.number, files.version)))
      .leftJoin(pages, eq(pages.id, files.pageId)).leftJoin(categories, categoryOfPage)
      .where(and(eq(files.wikiId, wikiId), isNull(files.deletedAt), inArray(files.name, named), who ? visibleFiles(who) : undefined)).orderBy(files.name)
    const [images, all] = await Promise.all([find(readerOf(entry)), find(null)])
    const left = named.filter((name) => !images.some((image) => image.name === name))
      .map((name) => ({ name, state: all.some((image) => image.name === name) ? 'limited' as const : 'missing' as const }))
    return { theme, values, css, images, left, bytes: images.reduce((total, { bytes }) => total + bytes, 0) }
  }

  /** Reads the text of a theme file and the names of its images. */
  async function read(path: string) {
    const zip = await unzip(path, (name) => name === 'theme.json' || IMAGE.test(name), { entries: 200, line: MOST_TEXT })
    try {
      if (!zip.has('theme.json')) throw new Flaw('theme.json is missing.')
      if (zip.size('theme.json') > MOST_TEXT) throw new Oversize('theme.json is too large.')
      const stored = new Map<string, string>()
      for (const name of zip.names()) {
        const clean = name === 'theme.json' ? null : imageName(IMAGE.exec(name)![1]!)
        if (clean === null) continue
        if (stored.has(clean)) throw new Flaw(`The name ${clean} is there twice.`)
        stored.set(clean, name)
      }
      if (stored.size > MOST_IMAGES) throw new Flaw(`It has too many images. There can be ${MOST_IMAGES}.`)
      if ([...stored.values()].reduce((total, name) => total + zip.size(name), 0) > MOST_FILE_BYTES) throw new Flaw(`Its images are too large. Together they can have ${MOST_FILE_BYTES / 1_000_000} MB.`)
      return { zip, stored, text: readTheme(await zip.read('theme.json')) }
    } catch (error) {
      zip.close()
      throw error
    }
  }

  function readTheme(data: Buffer): ThemeText {
    let value: unknown
    try {
      value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data))
    } catch {
      throw new Flaw('theme.json cannot be read.')
    }
    if (!isRecord(value) || typeof value.format !== 'number') throw new Flaw('theme.json does not describe a theme.')
    if (value.format > FORMAT) throw new Flaw('It comes from a newer version of WikiStead.')
    if (value.format !== FORMAT) throw new Flaw('theme.json does not describe a theme.')
    return { name: typeof value.name === 'string' ? value.name : '', values: value.values, css: value.css, images: isRecord(value.images) ? value.images : {} }
  }

  /** An image that every reader sees and that has the same content. */
  async function findSame(entry: Entry, image: CleanImage, name: string): Promise<string | null> {
    const rows = await db.select({ name: files.name, path: fileVersions.path }).from(files)
      .innerJoin(fileVersions, and(eq(fileVersions.fileId, files.id), eq(fileVersions.number, files.version)))
      .leftJoin(pages, eq(pages.id, files.pageId)).leftJoin(categories, categoryOfPage)
      .where(and(
        eq(files.wikiId, entry.wiki.id), isNull(files.deletedAt), visibleFiles(readerOf(entry)), eq(fileVersions.type, image.type),
        eq(fileVersions.bytes, image.data.length), eq(fileVersions.width, image.width), eq(fileVersions.height, image.height),
      )).orderBy(files.name).limit(MOST_ALIKE)
    for (const row of rows.sort((a, b) => Number(b.name === name) - Number(a.name === name))) {
      const data = await store.read(row.path).then(buffer).catch((error) => { if (error.code === 'ENOENT') return null; throw error })
      if (data?.equals(image.data)) return row.name
    }
    return null
  }

  /** The next name like this one that is not taken. */
  function freeName(taken: Set<string>, name: string): string {
    const dot = name.lastIndexOf('.')
    const [stem, ending] = [name.slice(0, dot), name.slice(dot)]
    for (let number = 1; ; number++) {
      // A name can have 100 characters, which the number may not go beyond.
      const next = number === 1 ? name : `${stem.slice(0, 90).replace(/-$/, '')}-${number}${ending}`
      if (!taken.has(next)) return next
    }
  }

  /** Adds what was read from a file, now that its images are stored. */
  async function addTheme(tx: Queries, person: Actor, wikiId: string, { title, typed, content, places, here, added, paths }: Opened): Promise<{ id: string; renamed: Record<string, string> }> {
    await holdPerson(tx, wikiId, person.accountId, 'change')
    await enter(tx, person, wikiId, 'manage', { lock: true })
    if (added.length > 0) await enter(tx, person, wikiId, 'upload')
    const names = (await tx.select({ name: themes.name }).from(themes).where(eq(themes.wikiId, wikiId))).map(({ name }) => name.toLowerCase())
    if (names.length >= MOST_THEMES) throw themeLimit()
    let name = title
    for (let number = 2; !typed && names.includes(name.toLowerCase()); number++) name = `${title.slice(0, MOST_THEME_NAME - 4).trim()} ${number}`

    const at = context.now()
    const all = new Map(here)
    if (added.length > 0) {
      const [used] = await tx.select({ bytes: sum(fileVersions.storedBytes) }).from(fileVersions).where(eq(fileVersions.wikiId, wikiId))
      const bytes = added.reduce((total, { image }) => total + image.storedBytes, 0)
      if (Number(used?.bytes ?? 0) + await bytesWaiting(tx, wikiId) + bytes > context.wikiStorage) {
        throw new Problem('storage-full', 'This wiki has no space left for the images of this theme. Ask the people who run this installation for more.', { field: 'file' })
      }
      const taken = new Set((await tx.select({ name: files.name }).from(files).where(and(eq(files.wikiId, wikiId), isNull(files.deletedAt)))).map(({ name }) => name))
      for (const { name, path, description, image } of added) {
        const free = freeName(taken, imageName(name, image.type))
        taken.add(free)
        all.set(name, free)
        const [file] = await tx.insert(files).values({ wikiId, name: free, description, version: 1, createdAt: at }).returning({ id: files.id })
        await tx.insert(fileVersions).values({ wikiId, fileId: file!.id, number: 1, kind: 'upload', authorId: person.accountId, path, description, ...image, createdAt: at })
      }
      await tx.delete(fileRemovals).where(inArray(fileRemovals.path, paths))
    }

    const renamed = Object.fromEntries([...all].filter(([name, now]) => name !== now))
    const nameOf = (name: string) => (Object.hasOwn(renamed, imageName(name)) ? renamed[imageName(name)] : undefined)
    const draft = {
      values: Object.fromEntries(Object.entries(content.values).map(([setting, value]) => [setting, themeSettings[setting]!.kind === 'image' ? nameOf(String(value)) ?? value : value])),
      css: renameImages(content.css, places, nameOf),
    }
    const id = await insertTheme(context, tx, wikiId, { name, values: {}, authorId: person.accountId })
    if (changedParts({ values: {}, css: '' }, draft).length > 0) {
      const { versionId } = await findTheme(tx, wikiId, id)
      await tx.insert(themeDrafts).values({ themeId: id, accountId: person.accountId, ...draft, baseId: versionId, saved: firstSave(), updatedAt: at })
    }
    await writeLog(tx, { wikiId, actor: person, action: 'theme-added', details: { theme: name }, at })
    return { id, renamed }
  }

  async function mayOpenFile(actor: Actor | null, wikiId: string): Promise<Entry> {
    const entry = await enter(db, actor, wikiId, 'manage')
    requireVerified(actor)
    return entry
  }

  return {
    /** Says what the file of a theme would have in it. */
    async describeFile(actor: Actor | null, wikiId: string, themeId: string): Promise<ThemeFile> {
      const { theme, images, left, bytes } = await collect(actor, wikiId, themeId)
      const drafts = await db.$count(themeDrafts, and(eq(themeDrafts.themeId, themeId), eq(themeDrafts.accountId, actor!.accountId)))
      return { name: theme.name, images: images.map(({ name }) => name), left, bytes, draft: drafts > 0 }
    },

    /** Puts the version of a theme that readers see into a file, with its images. */
    async writeFile(actor: Actor | null, wikiId: string, themeId: string): Promise<{ name: string; data: Readable }> {
      const { theme, values, css, images, bytes } = await collect(actor, wikiId, themeId)
      if (images.length > MOST_IMAGES) throw new Problem('theme-file-too-large', `This theme uses ${images.length} images. A file can have ${MOST_IMAGES}.`)
      if (bytes > MOST_FILE_BYTES) throw new Problem('theme-file-too-large', `The images of this theme are too large for a file. Together they can have ${MOST_FILE_BYTES / 1_000_000} MB.`)
      const zip = new ZipFile()
      const data = zip.outputStream as Readable
      const fail = (error: unknown) => { data.destroy(error as Error) }
      zip.on('error', fail)
      const options = { mtime: context.now(), mode: 0o100644 }
      zip.addBuffer(Buffer.from(README), 'README.txt', options)
      const text = { format: FORMAT, name: theme.name, values, css, images: Object.fromEntries(images.map(({ name, description }) => [name, description])) }
      zip.addBuffer(Buffer.from(`${JSON.stringify(text, null, 2)}\n`), 'theme.json', options)
      for (const { name, path } of images) {
        zip.addReadStreamLazy(`images/${name}`, { ...options, compress: false }, (give) => {
          store.read(path).then((stream) => {
            // Someone who stops in the middle would otherwise leave the image open.
            data.once('close', () => stream.destroy())
            if (data.destroyed) stream.destroy()
            else give(null, stream.once('error', fail))
          }, fail)
        })
      }
      zip.end()
      return { name: `${suggestPageName(theme.name, 'theme')}.theme.zip`, data }
    },

    /** Throws if someone could not open a theme file. Asked before the file is sent. */
    async mayOpenFile(actor: Actor | null, wikiId: string): Promise<void> {
      await mayOpenFile(actor, wikiId)
    },

    /**
     * Adds a theme from a file. Readers see nothing of it: what was in the file becomes a draft of the person. Without a
     * name it keeps its own. `renamed` has images whose name was taken, or that the wiki has under another one.
     */
    async openFile(actor: Actor | null, wikiId: string, path: string, name: string): Promise<{ id: string; renamed: Record<string, string>; problems: CssProblem[] }> {
      const entry = await mayOpenFile(actor, wikiId)
      const person = actor!
      const typed = name.trim() === '' ? null : checkThemeName(name)
      await countAttempt(context, { key: `themes:${person.accountId}`, count: 200, period: HOUR })
      const { zip, stored, text } = await read(path).catch((error) => { throw explain(error) })
      const part = <Value>(name: string, run: () => Value): Value => {
        try { return run() } catch (error) { throw error instanceof Problem ? invalidFile(`theme.json, ${error.field ?? name}: ${error.message}`) : error }
      }
      const paths: string[] = []
      const added: NewImage[] = []
      /** What images of the file are called here, as far as that is known before the wiki is locked. */
      const here = new Map<string, string>()
      try {
        const title = typed ?? part('name', () => checkThemeName(text.name))
        const content = part('theme', () => checkThemeContent({ values: text.values, css: text.css } as never))
        const [places, { problems }] = content.css === '' ? [[], { problems: [] }] : await Promise.all([heavy.images(content.css), heavy.css(content.css)])
        for (const name of new Set([...imagesIn(content.values), ...places.map(({ name }) => name)].map((name) => imageName(name)))) {
          const file = stored.get(name)
          if (!file) continue
          const description = part(file, () => checkLine('description', typeof text.images[name] === 'string' ? text.images[name] : '', { min: 0, max: 500 }))
          const image = await zip.read(file).then(keepImage).catch((error) => { throw explain(error, file) })
          const same = await findSame(entry, image, name)
          if (same) {
            here.set(name, same)
            continue
          }
          const path = `${wikiId}/${randomUUID()}`
          const own = [path, copyPath(path)]
          await db.insert(fileRemovals).values(own.map((path) => ({ path, dueAt: later(context, HOUR) })))
          paths.push(...own)
          await store.write(path, image.data)
          if (image.copy) await store.write(copyPath(path), image.copy.data)
          const { type, width, height, copy } = image
          added.push({ name, path, description, image: { type, width, height, bytes: image.data.length, storedBytes: image.data.length + (copy?.data.length ?? 0), pageWidth: copy?.width ?? null, pageHeight: copy?.height ?? null } })
        }
        return { ...await db.transaction((tx) => addTheme(tx, person, wikiId, { title, typed: typed !== null, content, places, here, added, paths })), problems }
      } catch (error) {
        if (paths.length > 0) await db.update(fileRemovals).set({ dueAt: context.now() }).where(inArray(fileRemovals.path, paths))
        if (violatedConstraint(error) === 'files_name') throw new Problem('busy', 'Someone added an image at the same moment. Try again.')
        throw nameTaken(error)
      } finally {
        zip.close()
      }
    },
  }
}
