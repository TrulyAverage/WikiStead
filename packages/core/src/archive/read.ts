import type { Context } from '../context.ts'
import { checkContent, checkSummary, imageName } from '../content.ts'
import { formatPageName, parseCategory, parsePageName } from '../page-names.ts'
import { checkOverrides, checkPermissions, type MemberRole, type Overrides } from '../permissions.ts'
import { Problem } from '../problem.ts'
import { MOST_ABOUT, MOST_ELEMENT_CODE, MOST_ELEMENT_CSS } from '../element-drafts.ts'
import { MOST_ELEMENT_LABEL, MOST_ELEMENTS, reachable } from '../elements.ts'
import { checkMenu } from '../menu.ts'
import { MOST_THEME_NAME, MOST_THEMES } from '../themes.ts'
import { isOwnName, normalizeDocument, type PageDocument, validateDocument } from '@wikistead/document'
import { checkFields, checkTemplate, namesIn, serializeTemplate, templateRegistry } from '@wikistead/elements'
import { checkTheme, isTooLong, tidyCss, TOO_LONG } from '@wikistead/theme'
import { LETTERINGS, LICENSES, MOST_APPROVALS } from '../wikis.ts'
import { check, explain, Flaw, flawed, MOST_FLAWS, Oversize } from './flaws.ts'
import { type ArchiveContent, type ArchiveElement, type ArchiveElementVersion, type ArchiveImage, type ArchiveImageVersion, type ArchiveLogEntry, type ArchivePage, type ArchivePerson, type ArchiveRevision, type ArchiveTheme, type ArchiveThemeCss, type ArchiveWiki, FORMAT } from './format.ts'
import { TooLong, unzip } from './unzip.ts'
import { type Fields, get, isFields, orNull, readAction, readChoice, readCount, readDetails, readFields, readFlag, readLine, readText, readTime } from './values.ts'

export interface ArchiveLimits {
  entries: number
  /** Bytes of all text together, after unpacking. */
  text: number
  line: number
  people: number
  pages: number
  /** Addresses that pages had before, all together. */
  addresses: number
  revisions: number
  themeVersions: number
  elementVersions: number
  /** Names that elements had before, all together. */
  elementNames: number
  imageVersions: number
  /** Entries of the wiki's log. */
  log: number
  /** Bytes of one image, and of all of them. */
  image: number
  images: number
  now(): Date
}

export const limitsOf = ({ wikiStorage, now }: Pick<Context, 'wikiStorage' | 'now'>): ArchiveLimits => ({
  entries: 500_000, text: 8e9, line: 12_000_000, people: 100_000, pages: 500_000, addresses: 500_000, revisions: 5_000_000, themeVersions: 100_000, elementVersions: 100_000, elementNames: 10_000, imageVersions: 1_000_000, log: 2_000_000, images: wikiStorage, now,
  // The limit for uploads would be wrong here. Cleaning can make an image larger, and it is the clean one that is stored.
  image: 200_000_000,
})

/** An archive in which everything was checked. */
export interface Archive {
  wiki: ArchiveWiki
  people: ArchivePerson[]
  /** `images` and `bytes` are about stored data. Versions that share it count once. `text` is the size of everything else. */
  totals: { pages: number; revisions: number; images: number; bytes: number; text: number }
  themes(): AsyncGenerator<ArchiveTheme>
  css(): AsyncGenerator<ArchiveThemeCss>
  elements(): AsyncGenerator<ArchiveElement>
  elementVersions(): AsyncGenerator<ArchiveElementVersion & { content: boolean }>
  pages(): AsyncGenerator<ArchivePage>
  history(): AsyncGenerator<ArchiveRevision>
  images(): AsyncGenerator<ArchiveImage>
  log(): AsyncGenerator<ArchiveLogEntry>
  image(file: string): Promise<Buffer>
  close(): Promise<void>
}

const TEXTS = ['wiki.json', 'people.json', 'themes.jsonl', 'theme-css.jsonl', 'elements.jsonl', 'element-versions.jsonl', 'pages.jsonl', 'history.jsonl', 'images.jsonl', 'log.jsonl']
/** The version of the format in which some of them came. */
const SINCE: Record<string, number> = { 'themes.jsonl': 2, 'theme-css.jsonl': 3, 'elements.jsonl': 4, 'element-versions.jsonl': 4 }
const IMAGE_FILE = /^image(s|-versions)\/[^/]{1,300}$/
const ROLES: MemberRole[] = ['member', 'trusted', 'moderator', 'admin', 'owner']
const REVISION_KINDS = ['create', 'edit', 'restore', 'rename', 'delete', 'undelete', 'revert'] as const
const FILE_KINDS = ['upload', 'replace', 'restore', 'delete', 'undelete', 'revert'] as const

const size = (bytes: number) => (bytes >= 1e9 ? `${Number((bytes / 1e9).toFixed(1))} GB` : `${Math.ceil(bytes / 1e6)} MB`)

/** Opens an archive and checks all of it, except for the pictures in the images. Everything in it can be made up. */
export async function openArchive(path: string, limits: ArchiveLimits): Promise<Archive> {
  const now = limits.now()
  const zip = await unzip(path, (name) => TEXTS.includes(name) || IMAGE_FILE.test(name), limits).catch((error) => { throw explain(error) })

  /** Reads a file line by line. Goes on after a mistake, so that people see more than one of them. */
  async function* read<Value>(name: string, parse: (fields: Fields, index: number) => Value): AsyncGenerator<Value> {
    const flaws: string[] = []
    let line = 0
    let index = 0
    try {
      for await (const data of zip.lines(name)) {
        line++
        if (data.every((byte) => byte === 0x20 || byte === 0x0d || byte === 0x09)) continue
        try {
          yield parse(readFields(parseJson(data)), index++)
        } catch (error) {
          flaws.push(describe(error, `${name}, line ${line}`))
          if (flaws.length === MOST_FLAWS) break
        }
      }
    } catch (error) {
      if (!(error instanceof TooLong)) throw error
      flaws.push(`${name}, line ${line + 1}: This line is too long.`)
    }
    if (flaws.length > 0) throw flawed(flaws)
  }

  /** Reads a file that is a single value. */
  async function readWhole<Value>(name: string, parse: (value: unknown) => Value): Promise<Value> {
    if (zip.size(name) > limits.line) throw new Oversize(`${name} is too large.`)
    const data = await zip.read(name)
    try {
      return parse(parseJson(data))
    } catch (error) {
      throw error instanceof Flaw ? flawed([describe(error, name)]) : error
    }
  }

  async function readEverything(): Promise<Archive> {
    const { wiki, format } = await readWhole('wiki.json', (value) => ({ wiki: readWiki(readFields(value), now), format: Number(get(readFields(value), 'format')) }))
    const texts = TEXTS.filter((name) => format >= (SINCE[name] ?? 1))
    const [hasThemes, hasCss, hasElements] = ['themes.jsonl', 'theme-css.jsonl', 'elements.jsonl'].map((name) => texts.includes(name))
    for (const name of texts) if (!zip.has(name)) throw new Flaw(`${name} is missing.`)
    const text = texts.reduce((sum, name) => sum + zip.size(name), 0)
    if (text > limits.text) throw new Oversize(`The archive has more text than can be restored. The limit is ${size(limits.text)}.`)
    const people = await readWhole('people.json', (value) => {
      if (!Array.isArray(value)) throw new Flaw('This is not a list.')
      if (value.length > limits.people) throw new Oversize(`The archive names too many people. The limit is ${limits.people.toLocaleString('en-GB')}.`)
      const flaws: string[] = []
      const people = value.flatMap((entry, index) => {
        try {
          return readPerson(readFields(entry), index)
        } catch (error) {
          if (flaws.length < MOST_FLAWS) flaws.push(describe(error, `people.json, entry ${index + 1}`))
          return []
        }
      })
      if (flaws.length > 0) throw flawed(flaws)
      return people
    })

    const someone = (fields: Fields, name: string): number => {
      const person = readCount(fields, name)
      if (person > people.length) throw new Flaw(`There is no person ${person}.`, name)
      return person
    }
    let themeCount = 0
    const themeOf = (fields: Fields, name: string, part = name): number => {
      const theme = check(part, () => readCount(fields, name))
      if (theme > themeCount) throw new Flaw(`There is no theme ${theme}.`, part)
      return theme
    }
    async function* themes(): AsyncGenerator<ArchiveTheme> {
      if (hasThemes) yield* read('themes.jsonl', (fields, index) => readTheme(fields, index, now, someone))
    }

    /** How many versions each theme has. Filled by the first look at the themes. */
    const versionCounts: number[] = []
    async function* css(): AsyncGenerator<ArchiveThemeCss> {
      let last = { theme: 0, version: 0 }
      if (hasCss) yield* read('theme-css.jsonl', (fields) => {
        const theme = themeOf(fields, 'theme')
        const version = readCount(fields, 'version')
        if (version > versionCounts[theme - 1]!) throw new Flaw(`This theme has no version ${version}.`, 'version')
        if (theme < last.theme || (theme === last.theme && version <= last.version)) throw new Flaw('The lines have to be in the order of themes and versions.')
        last = { theme, version }
        return { theme, version, css: readCss(get(fields, 'css')) }
      })
    }

    async function* elements(): AsyncGenerator<ArchiveElement> {
      if (hasElements) yield* read('elements.jsonl', (fields, index) => readElement(fields, index, now))
    }
    let elementCount = 0
    async function* elementVersions(): AsyncGenerator<ArchiveElementVersion & { content: boolean }> {
      if (!hasElements) return
      let last = { element: 0, number: 0 }
      yield* read('element-versions.jsonl', (fields) => {
        const element = readCount(fields, 'element')
        if (element > elementCount) throw new Flaw(`There is no element ${element}.`, 'element')
        if (element !== last.element) {
          if (element < last.element) throw new Flaw(`The versions of element ${element} do not follow each other.`)
          if (element > last.element + 1) throw new Flaw(`Element ${last.element + 1} has no versions.`)
          last = { element, number: 0 }
        }
        const number = last.number + 1
        if (readCount(fields, 'number') !== number) throw new Flaw(`This element has no version ${number}.`)
        last = { element, number }
        return readElementVersion(fields, element, number, now, someone)
      })
      if (last.element < elementCount) throw new Flaw(`element-versions.jsonl: Element ${last.element + 1} has no versions.`)
    }

    /** Where each page is in the end. Filled by the first look at the pages. */
    const places: { address: string; deleted: boolean }[] = []
    const pageOf = (fields: Fields, name: string): number => {
      const page = readCount(fields, name)
      if (page > places.length) throw new Flaw(`There is no page ${page}.`, name)
      return page
    }

    const pages = () => read('pages.jsonl', (fields, index) => readPage(fields, index, now))
    async function* history(): AsyncGenerator<ArchiveRevision> {
      let page = 0
      let last: ArchiveRevision | null = null
      /** The versions of this page that have a content of their own. */
      let own = new Set<number>()
      const finish = () => {
        if (!last) return
        const place = places[page - 1]!
        if (last.address !== place.address) throw new Flaw(`history.jsonl: The last version of page ${page} has another address than the page.`)
        if (place.deleted && !last.deleted) throw new Flaw(`history.jsonl: Page ${page} is deleted, but its last version is not.`)
        if (!place.deleted && last.deleted) throw new Flaw(`history.jsonl: The last version of page ${page} is deleted, but the page is not.`)
      }
      const ends: string[] = []
      const end = () => {
        try { finish() } catch (error) { if (ends.length < MOST_FLAWS) ends.push((error as Flaw).message) }
      }
      for await (const revision of read('history.jsonl', (fields) => {
        const next = readCount(fields, 'page')
        if (next > places.length) throw new Flaw(`There is no page ${next}.`)
        if (next !== page) {
          if (next < page) throw new Flaw(`The versions of page ${next} do not follow each other.`)
          if (next > page + 1) throw new Flaw(`Page ${page + 1} has no versions.`)
          end()
          page = next
          last = null
          own = new Set()
        }
        const expected: number = (last?.number ?? 0) + 1
        if (readCount(fields, 'number') !== expected) throw new Flaw(`This page has no version ${expected}.`)
        const revision = readRevision(fields, now, someone, hasThemes ? themeOf : null, own)
        if (!('sameAs' in revision.content)) own.add(revision.number)
        last = revision
        return revision
      })) yield revision
      end()
      if (page < places.length) ends.push(`history.jsonl: Page ${page + 1} has no versions.`)
      if (ends.length > 0) throw flawed(ends)
    }
    const images = () => read('images.jsonl', (fields, index) => readImage(fields, index, now, someone, pageOf))
    const log = () => read('log.jsonl', (fields): ArchiveLogEntry => {
      const by = get(fields, 'by')
      const page = get(fields, 'page')
      const action = readAction(fields)
      return {
        at: readTime(fields, 'at', now), action, by: by === 'operator' ? by : orNull(fields, 'by', someone), target: orNull(fields, 'target', someone),
        page: page === 'removed' ? page : orNull(fields, 'page', pageOf), details: readDetails(fields, action),
      }
    })

    // From here on, everything is looked at once before anyone gets it.
    const themeNames = new Set<string>()
    const sameNames: string[] = []
    let themeVersions = 0
    for await (const { theme, name, versions } of themes()) {
      atMost('themes', themeCount = theme, MOST_THEMES)
      atMost('versions of themes', themeVersions += versions.length, limits.themeVersions)
      versionCounts.push(versions.length)
      if (themeNames.has(name.toLowerCase())) sameNames.push(`themes.jsonl, line ${theme}, name: Another theme already has this name.`)
      themeNames.add(name.toLowerCase())
    }
    if (sameNames.length > 0) throw flawed(sameNames.slice(0, MOST_FLAWS))
    if (hasThemes) {
      await readWhole('wiki.json', (value) => {
        const fields = readFields(value)
        themeOf(fields, 'theme')
        for (const name of Object.keys(wiki.categoryThemes)) themeOf(wiki.categoryThemes, name, 'categoryThemes')
      })
    }
    for await (const _ of css());

    /** The names that elements have or had, with the one they have now. */
    const elementNames = new Map<string, string>()
    const namesNow: string[] = []
    const elementFlaws: string[] = []
    for await (const { element, name, formerNames } of elements()) {
      atMost('elements of its own', elementCount = element, MOST_ELEMENTS)
      atMost('old names of elements', elementNames.size + formerNames.length, limits.elementNames)
      for (const [index, own] of [name, ...formerNames].entries()) {
        if (elementNames.has(own) && elementFlaws.length < MOST_FLAWS) elementFlaws.push(`elements.jsonl, line ${element}, ${index === 0 ? 'name' : 'formerNames'}: Another element is or was called ${own}.`)
        elementNames.set(own, name)
      }
      namesNow.push(name)
    }
    if (elementFlaws.length > 0) throw flawed(elementFlaws)
    /** What the version in use has in it. */
    const uses = new Map<string, string[]>()
    let elementVersionCount = 0
    for await (const { element, document } of elementVersions()) {
      atMost('versions of elements', ++elementVersionCount, limits.elementVersions)
      uses.set(namesNow[element - 1]!, namesIn(document))
    }
    const graph = { uses, now: (name: string) => elementNames.get(name) ?? name }
    const circles = namesNow.flatMap((name, index) => (reachable(uses.get(name)!, graph).has(name) ? [`elements.jsonl, line ${index + 1}: This element contains itself, directly or through another one.`] : []))
    if (circles.length > 0) throw flawed(circles.slice(0, MOST_FLAWS))

    const live = new Set<string>()
    const old = new Set<string>()
    const taken: string[] = []
    for await (const { page, address, oldAddresses, deletedAt } of pages()) {
      atMost('pages', page, limits.pages)
      atMost('old addresses of pages', old.size + oldAddresses.length, limits.addresses)
      places.push({ address, deleted: deletedAt !== null })
      const report = (part: string, message: string) => { if (taken.length < MOST_FLAWS) taken.push(`pages.jsonl, line ${page}, ${part}: ${message}`) }
      if (deletedAt === null) {
        if (live.has(address)) report('address', 'Another page already has this address.')
        live.add(address)
      }
      for (const address of oldAddresses) {
        if (old.has(address)) report('oldAddresses', `${address} is there twice.`)
        old.add(address)
      }
    }
    if (taken.length === 0) {
      for await (const { page, oldAddresses } of old.size > 0 ? pages() : []) {
        for (const address of oldAddresses) if (live.has(address)) taken.push(`pages.jsonl, line ${page}, oldAddresses: There is a page at ${address}.`)
        if (taken.length >= MOST_FLAWS) break
      }
    }
    if (taken.length > 0) throw flawed(taken.slice(0, MOST_FLAWS))

    const totals = { pages: places.length, revisions: 0, images: 0, bytes: 0, text }
    for await (const _ of history()) atMost('versions of pages', ++totals.revisions, limits.revisions)

    const names = new Set<string>()
    const files = new Set<string>()
    const flaws: string[] = []
    let imageVersions = 0
    for await (const { image, name, deletedAt, versions } of images()) {
      atMost('versions of images', imageVersions += versions.length, limits.imageVersions)
      const report = (part: string, message: string) => { if (flaws.length < MOST_FLAWS) flaws.push(`images.jsonl, line ${image}, ${part}: ${message}`) }
      if (deletedAt === null) {
        if (names.has(name)) report('name', 'Another image already has this name.')
        names.add(name)
      }
      for (const { file } of versions) {
        if (typeof file !== 'string') continue
        if (!zip.has(file)) report('file', `${file} is not in the archive.`)
        if (files.has(file)) report('file', `${file} already belongs to another version.`)
        files.add(file)
        const bytes = zip.size(file)
        if (bytes > limits.image) throw new Oversize(`The image ${file} is too large. The limit is ${size(limits.image)}.`)
        totals.images++
        totals.bytes += bytes
      }
    }
    if (flaws.length > 0) throw flawed(flaws)
    if (totals.bytes > limits.images) throw new Oversize(`The images need more space than a wiki has here. They take up ${size(totals.bytes)}, and the limit is ${size(limits.images)}.`)
    let entries = 0
    for await (const _ of log()) atMost('entries in its log', ++entries, limits.log)

    return { wiki, people, totals, themes, css, elements, elementVersions, pages, history, images, log, image: (file) => zip.read(file), close: async () => zip.close() }
  }

  try {
    return await readEverything()
  } catch (error) {
    zip.close()
    throw explain(error)
  }
}

function atMost(what: string, count: number, limit: number): void {
  if (count > limit) throw new Oversize(`The archive has too many ${what}. The limit is ${limit.toLocaleString('en-GB')}.`)
}

/** What is wrong, with the place it was found in. */
function describe(error: unknown, place: string): string {
  // Values nested without end exhaust the stack of a function that follows them.
  if (error instanceof RangeError) return `${place}: This is nested too deeply.`
  if (!(error instanceof Flaw)) throw error
  return `${place}${error.part ? `, ${error.part}` : ''}: ${error.message}`
}

const decoder = new TextDecoder('utf-8', { fatal: true })
function parseJson(data: Buffer): unknown {
  try {
    return JSON.parse(decoder.decode(data))
  } catch {
    throw new Flaw('This is not JSON.')
  }
}

function readWiki(fields: Fields, now: Date): ArchiveWiki {
  const format = readCount(fields, 'format')
  if (format > FORMAT) throw new Problem('archive-newer', 'This archive comes from a later version of WikiStead. This website has to be updated before it can restore it.')
  const settings = readFields(get(fields, 'settings'), 'settings')
  const approvals = get(settings, 'approvals')
  if (!Number.isInteger(approvals) || Number(approvals) < 0 || Number(approvals) > MOST_APPROVALS) throw new Flaw(`This has to be a whole number from 0 to ${MOST_APPROVALS}.`, 'approvals')
  const categories: Record<string, Overrides> = {}
  for (const [name, overrides] of Object.entries(readFields(get(fields, 'categories'), 'categories'))) {
    if (parseCategory(name) !== name) throw new Flaw(`"${name.slice(0, 100)}" cannot be a category.`, 'categories')
    categories[name] = check('categories', () => checkOverrides(overrides))
  }
  const categoryThemes: Record<string, number> = {}
  // Archives of version 1 are from before there were themes and menus.
  const isOld = format === 1
  for (const [name, theme] of isOld ? [] : Object.entries(readFields(get(fields, 'categoryThemes'), 'categoryThemes'))) {
    if (name === '' || parseCategory(name) !== name) throw new Flaw(`"${name.slice(0, 100)}" cannot be a category.`, 'categoryThemes')
    categoryThemes[name] = theme as number
  }
  return {
    format: FORMAT, exportedAt: readTime(fields, 'exportedAt', now), from: readLine(fields, 'from', { min: 0, max: 300 }),
    name: readLine(fields, 'name', { min: 1, max: 80 }), description: readLine(fields, 'description', { min: 0, max: 300 }),
    settings: {
      lettering: readChoice(settings, 'lettering', LETTERINGS), license: readChoice(settings, 'license', LICENSES), joinPolicy: readChoice(settings, 'joinPolicy', ['automatic', 'request', 'invitation']),
      approvals: Number(approvals), permissions: check('permissions', () => checkPermissions(get(settings, 'permissions'))),
    },
    categories, categoryThemes, theme: isOld ? null : readCount(fields, 'theme'), menu: isOld ? null : orNull(fields, 'menu', () => readMenu(get(fields, 'menu'))),
  }
}

function readMenu(value: unknown): ArchiveWiki['menu'] {
  try {
    return checkMenu(value)
  } catch (error) {
    if (!(error instanceof Problem)) throw error
    // What is wrong with the form of a menu is said in words about a screen.
    throw new Flaw(error.field === 'menu' && !/at most/.test(error.message) ? 'This is not a menu.' : error.message, 'menu')
  }
}

function readTheme(fields: Fields, index: number, now: Date, someone: Someone): ArchiveTheme {
  if (readCount(fields, 'theme') !== index + 1) throw new Flaw(`This has to be ${index + 1}.`, 'theme')
  const list = get(fields, 'versions')
  if (!Array.isArray(list) || list.length === 0) throw new Flaw('There has to be at least one.', 'versions')
  return {
    theme: index + 1, name: readLine(fields, 'name', { min: 1, max: MOST_THEME_NAME }), adminsOnly: readFlag(fields, 'adminsOnly'),
    versions: list.map((value, place) => {
      const version = readFields(value, 'versions')
      if (readCount(version, 'number') !== place + 1) throw new Flaw(`This has to be ${place + 1}.`, 'number')
      const values = checkTheme(get(version, 'values'))
      if (!values.ok) throw new Flaw(values.problems[0]!.message, 'values')
      return { number: place + 1, by: orNull(version, 'by', someone), at: readTime(version, 'at', now), note: readLine(version, 'note', { min: 0, max: 300 }), values: values.values }
    }),
  }
}

function readElementName(value: unknown, part: string): string {
  // Names that WikiStead uses itself are fine. It can have got an element of that name later.
  if (typeof value !== 'string' || !isOwnName(value)) throw new Flaw('This cannot be the name of an element.', part)
  return value
}

function readElement(fields: Fields, index: number, now: Date): ArchiveElement {
  if (readCount(fields, 'element') !== index + 1) throw new Flaw(`This has to be ${index + 1}.`, 'element')
  const former = get(fields, 'formerNames')
  if (!Array.isArray(former)) throw new Flaw('This is not a list.', 'formerNames')
  return {
    element: index + 1, name: readElementName(get(fields, 'name'), 'name'), formerNames: former.map((name) => readElementName(name, 'formerNames')), deletedAt: orNull(fields, 'deletedAt', () => readTime(fields, 'deletedAt', now)),
  }
}

const templates = templateRegistry('any')
/** `content` says whether people can write freely in it. */
function readElementVersion(fields: Fields, element: number, number: number, now: Date, someone: Someone): ArchiveElementVersion & { content: boolean } {
  const list = checkFields(get(fields, 'fields'))
  if (!list.ok) throw new Flaw(`Field ${list.problems[0]!.field + 1}: ${list.problems[0]!.message}`, 'fields')
  const read = validateDocument(get(fields, 'document'), templates)
  if (!read.ok) throw new Flaw(read.problems[0]!.message, 'document')
  const document = normalizeDocument(read.document, templates)
  const { problems, content } = checkTemplate(document, list.fields)
  if (problems.length > 0) throw new Flaw(problems[0]!.message, 'document')
  if (serializeTemplate(document).length > MOST_ELEMENT_CODE) throw new Flaw(`This is too long. The code of an element can have ${MOST_ELEMENT_CODE / 1000} KB.`, 'document')
  const css = get(fields, 'css')
  return {
    element, number, by: orNull(fields, 'by', someone), at: readTime(fields, 'at', now), note: readLine(fields, 'note', { min: 0, max: 300 }),
    label: readLine(fields, 'label', { min: 1, max: MOST_ELEMENT_LABEL }), about: readLine(fields, 'about', { min: 0, max: MOST_ABOUT }), fields: list.fields, document, css: css === '' ? '' : readCss(css, MOST_ELEMENT_CSS), content,
  }
}

/** Rules that themes and elements cannot have are no flaw. They stay in the text and reach no page. */
function readCss(value: unknown, most?: number): string {
  if (typeof value !== 'string') throw new Flaw('This is not text.', 'css')
  if (isTooLong(value, most)) throw new Flaw(most ? `This is too long. The CSS of an element can have ${most / 1000} KB.` : TOO_LONG, 'css')
  if (tidyCss(value) !== value || value === '') throw new Flaw('This has characters that CSS cannot have here.', 'css')
  return value
}

function readPerson(fields: Fields, index: number): ArchivePerson {
  if (readCount(fields, 'person') !== index + 1) throw new Flaw(`This has to be ${index + 1}.`, 'person')
  return { person: index + 1, name: orNull(fields, 'name', () => readLine(fields, 'name', { min: 1, max: 100 })), role: orNull(fields, 'role', () => readChoice(fields, 'role', ROLES)) }
}

function readAddress(text: unknown, part: string): string {
  const name = typeof text === 'string' ? parsePageName(text) : null
  if (!name || formatPageName(name) !== text) throw new Flaw('This cannot be the address of a page.', part)
  return text
}

function readPage(fields: Fields, index: number, now: Date): ArchivePage {
  if (readCount(fields, 'page') !== index + 1) throw new Flaw(`This has to be ${index + 1}.`, 'page')
  const old = get(fields, 'oldAddresses')
  if (!Array.isArray(old)) throw new Flaw('This is not a list.', 'oldAddresses')
  return {
    page: index + 1, address: readAddress(get(fields, 'address'), 'address'), oldAddresses: old.map((address) => readAddress(address, 'oldAddresses')),
    overrides: check('overrides', () => checkOverrides(get(fields, 'overrides'))), deletedAt: orNull(fields, 'deletedAt', () => readTime(fields, 'deletedAt', now)),
  }
}

type Someone = (fields: Fields, name: string) => number

function readRevision(fields: Fields, now: Date, someone: Someone, themeOf: Someone | null, own: Set<number>): ArchiveRevision {
  const number = readCount(fields, 'number')
  const content = readFields(get(fields, 'content'), 'content')
  return {
    page: readCount(fields, 'page'), number, kind: readChoice(fields, 'kind', REVISION_KINDS), address: readAddress(get(fields, 'address'), 'address'),
    by: someone(fields, 'by'), approvedBy: orNull(fields, 'approvedBy', someone), at: readTime(fields, 'at', now),
    summary: check('summary', () => checkSummary(readText(fields, 'summary'))), summaryHidden: readFlag(fields, 'summaryHidden'),
    restoredFrom: orNull(fields, 'restoredFrom', (fields, name) => readEarlier(fields, name, number)), deleted: readFlag(fields, 'deleted'),
    content: get(content, 'sameAs') === undefined ? readContent(content, themeOf) : { sameAs: readSame(content, own) },
  }
}

function readEarlier(fields: Fields, name: string, number: number): number {
  const earlier = readCount(fields, name)
  if (earlier >= number) throw new Flaw('This has to be an earlier version.', name)
  return earlier
}

function readSame(fields: Fields, own: Set<number>): number {
  const number = readCount(fields, 'sameAs')
  if (!own.has(number)) throw new Flaw(`Version ${number} does not come earlier, or has no content of its own.`, 'sameAs')
  return number
}

function readContent(fields: Fields, themeOf: Someone | null): ArchiveContent {
  const tags = get(fields, 'tags')
  if (!Array.isArray(tags) || tags.some((tag) => typeof tag !== 'string')) throw new Flaw('This is not a list of texts.', 'tags')
  const input = { title: readText(fields, 'title'), tags, theme: null, document: get(fields, 'document') as PageDocument }
  const content = check('document', () => checkContent(input))
  return { ...content, theme: themeOf && orNull(fields, 'theme', (fields, name) => themeOf(fields, name)), license: readChoice(fields, 'license', LICENSES), hidden: readFlag(fields, 'hidden') }
}

function readImage(fields: Fields, index: number, now: Date, someone: Someone, pageOf: Someone): ArchiveImage {
  if (readCount(fields, 'image') !== index + 1) throw new Flaw(`This has to be ${index + 1}.`, 'image')
  const name = readText(fields, 'name')
  if (name.length > 110 || imageName(name) !== name || !/\.(png|jpg|gif|webp|avif)$/.test(name)) throw new Flaw('This cannot be the name of an image.', 'name')
  const list = get(fields, 'versions')
  if (!Array.isArray(list) || list.length === 0) throw new Flaw('There has to be at least one.', 'versions')
  const own = new Set<number>()
  const versions = list.map((value, place): ArchiveImageVersion => {
    const version = readFields(value, 'versions')
    const number = place + 1
    if (readCount(version, 'number') !== number) throw new Flaw(`This has to be ${number}.`, 'number')
    const file = get(version, 'file')
    if (!isFields(file) && (typeof file !== 'string' || !IMAGE_FILE.test(file))) throw new Flaw('This has to be a file in images or image-versions.', 'file')
    if (!isFields(file)) own.add(number)
    return {
      number, kind: readChoice(version, 'kind', FILE_KINDS), by: someone(version, 'by'), approvedBy: orNull(version, 'approvedBy', someone), at: readTime(version, 'at', now),
      description: readLine(version, 'description', { min: 0, max: 500 }), deleted: readFlag(version, 'deleted'), file: isFields(file) ? { sameAs: readSame(file, own) } : file,
    }
  })
  const deletedAt = orNull(fields, 'deletedAt', () => readTime(fields, 'deletedAt', now))
  if (versions.at(-1)!.deleted !== (deletedAt !== null)) throw new Flaw('The last version says something else.', 'deletedAt')
  return { image: index + 1, name, description: readLine(fields, 'description', { min: 0, max: 500 }), page: orNull(fields, 'page', pageOf), deletedAt, versions }
}
