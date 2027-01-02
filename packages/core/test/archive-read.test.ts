import { createWriteStream } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import * as fc from 'fast-check'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { ZipFile } from 'yazl'
import { type Archive, type ArchiveLimits, limitsOf, openArchive } from '../src/archive/read.ts'
import { writeArchive } from '../src/archive/write.ts'
import { Problem } from '../src/index.ts'
import { buildFullWiki } from './full-wiki.ts'
import { createWorld, type World } from './setup.ts'
import { json, lines, readZip } from './zip.ts'

let world: World
let folder: string
let good: string
let files: Map<string, Buffer>
let limits: ArchiveLimits
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'wikistead-read-test-'))
  good = join(folder, 'good.zip')
  world = await createWorld()
  const { wikiId } = await buildFullWiki(world)
  await writeArchive(world.context, wikiId, good)
  files = await readZip(good)
  limits = limitsOf(world.context)
}, 30_000)
afterAll(async () => {
  await world.close()
  await rm(folder, { recursive: true })
})

type Parts = Record<string, string | Buffer | object | object[]>
let count = 0
/** Writes an archive with other contents. Lists become lines. */
async function pack(parts: Parts, options: { mode?: Record<string, number>; store?: boolean } = {}): Promise<string> {
  const path = join(folder, `${++count}.zip`)
  const zip = new ZipFile()
  for (const [name, part] of Object.entries(parts)) {
    const data = Buffer.isBuffer(part) ? part : Buffer.from(typeof part === 'string' ? part : Array.isArray(part) && name.endsWith('l') ? part.map((line) => `${JSON.stringify(line)}\n`).join('') : JSON.stringify(part))
    zip.addBuffer(data, name, { compress: !options.store, mode: options.mode?.[name] ?? 0o100644 })
  }
  zip.end()
  await pipeline(zip.outputStream, createWriteStream(path))
  return path
}

const WIKI = {
  format: 4, exportedAt: '2026-01-01T00:00:00.000Z', from: 'https://harbour.example.org/', name: 'Harbour', description: '',
  settings: {
    lettering: 'sturdy', license: 'cc-by-sa-4.0', joinPolicy: 'request', approvals: 3,
    permissions: { view: 'visitor', create: 'member', edit: 'member', rename: 'trusted', delete: 'moderator', upload: 'member', moderate: 'moderator', manage: 'admin' },
  },
  categories: {}, categoryThemes: {}, theme: 1, menu: null,
}
const THEME = { theme: 1, name: 'Standard', adminsOnly: false, versions: [{ number: 1, by: null as number | null, at: '2025-01-01T10:00:00.000Z', note: '', values: {} as object }] as any[] }
const ELEMENT = { element: 1, name: 'card', formerNames: [] as string[], deletedAt: null as string | null }
const FIELD = { name: 'name', label: 'Name', kind: 'text', start: '', help: '', required: false }
const text = (words: string, marks?: object[]) => ({ version: 1, children: [{ type: 'paragraph', children: [{ type: 'text', text: words, ...(marks && { marks }) }] }] })
const ELEMENT_VERSION = { element: 1, number: 1, by: 1 as number | null, at: '2025-01-01T10:00:00.000Z', note: '', label: 'Card', about: '', fields: [FIELD] as object[], document: text('[name]') as object, css: '' }
const PAGE = { page: 1, address: 'start', oldAddresses: [] as string[], overrides: {}, deletedAt: null as string | null }
const REVISION = {
  page: 1, number: 1, kind: 'create', address: 'start', by: 1, approvedBy: null as number | null, at: '2025-01-01T10:00:00.000Z', summary: '', summaryHidden: false, restoredFrom: null as number | null, deleted: false,
  content: { title: 'Start', tags: [] as string[], theme: null as number | null, document: text('Hello.') as object, license: 'cc-by-sa-4.0', hidden: false } as object,
}
const VERSION = { number: 1, kind: 'upload', by: 1, approvedBy: null, at: '2025-01-01T10:00:00.000Z', description: '', deleted: false, file: 'images/map.png' as string | object }
const IMAGE = { image: 1, name: 'map.png', description: '', page: null as number | null, deletedAt: null as string | null, versions: [VERSION] as object[] }
const ENTRY = { at: '2025-01-01T10:00:00.000Z', action: 'role', by: 1 as number | string | null, target: 1, page: null as number | string | null, details: { from: 'member', to: 'trusted' } as object }
const base = (): Record<string, any> => structuredClone({
  'wiki.json': WIKI, 'people.json': [{ person: 1, name: 'mara', role: 'owner' }], 'themes.jsonl': [THEME], 'theme-css.jsonl': [{ theme: 1, version: 1, css: 'p { top: 0 }' }], 'elements.jsonl': [ELEMENT], 'element-versions.jsonl': [ELEMENT_VERSION], 'pages.jsonl': [PAGE], 'history.jsonl': [REVISION], 'images.jsonl': [IMAGE], 'log.jsonl': [ENTRY],
  'images/map.png': 'not checked here',
})

/** What is wrong with an archive, as a person gets to see it. */
async function flaws(path: string, other: Partial<ArchiveLimits> = {}): Promise<string[]> {
  const error = await openArchive(path, { ...limits, ...other }).then(async (archive) => { await archive.close(); return null }, (error) => error)
  if (error === null) return []
  if (!(error instanceof Problem)) throw error
  return [error.code, ...error.details.problems as string[] ?? []]
}

const collect = async <Value>(values: AsyncIterable<Value>): Promise<Value[]> => { const all = []; for await (const value of values) all.push(value); return all }
async function everything(archive: Archive) {
  return { wiki: archive.wiki, people: archive.people, themes: await collect(archive.themes()), css: await collect(archive.css()), elements: await collect(archive.elements()), elementVersions: await collect(archive.elementVersions()), pages: await collect(archive.pages()), history: await collect(archive.history()), images: await collect(archive.images()), log: await collect(archive.log()) }
}

describe('reading what was written', () => {
  test('gives the same values', async () => {
    const archive = await openArchive(good, limits)
    const read = await everything(archive)
    expect(read).toEqual({
      wiki: json(files, 'wiki.json'), people: json(files, 'people.json'), themes: lines(files, 'themes.jsonl'), css: lines(files, 'theme-css.jsonl'), elements: lines(files, 'elements.jsonl'), elementVersions: lines(files, 'element-versions.jsonl').map((line) => expect.objectContaining(line)), pages: lines(files, 'pages.jsonl'), history: lines(files, 'history.jsonl'), images: lines(files, 'images.jsonl'), log: lines(files, 'log.jsonl'),
    })
    const stored = [...files].filter(([name]) => /^image(s|-versions)\//.test(name))
    expect(archive.totals).toEqual({ pages: read.pages.length, revisions: read.history.length, images: stored.length, bytes: stored.reduce((sum, [, data]) => sum + data.length, 0),
      text: [...files].filter(([name]) => /^[a-z-]+\.jsonl?$/.test(name)).reduce((sum, [, data]) => sum + data.length, 0) })
    for (const [name, data] of stored) expect((await archive.image(name)).equals(data), name).toBe(true)
    await archive.close()
  })

  test('works for a small one written by hand, with files that are not known', async () => {
    expect(await flaws(await pack(base()))).toEqual([])
    expect(await flaws(await pack({ 'notes.txt': 'Mine', 'a/b/c.jsonl': '{', ...base(), 'images/other.txt': 'x' }))).toEqual([])
    expect(await flaws(await pack({ ...base(), 'elements.jsonl': '', 'element-versions.jsonl': '', 'pages.jsonl': '', 'history.jsonl': '', 'images.jsonl': '', 'log.jsonl': '', 'people.json': [] }))).toEqual([])
    // An element with the name of one that WikiStead got later.
    expect(await flaws(await pack({ ...base(), 'elements.jsonl': [{ ...ELEMENT, name: 'box', formerNames: ['image'] }] }))).toEqual([])
    // A field from the future, and line ends from Windows.
    expect(await flaws(await pack({ ...base(), 'pages.jsonl': `${JSON.stringify({ ...PAGE, colour: 'red' })}\r\n\r\n` }))).toEqual([])
  })

  test('works for generated wikis', async () => {
    const word = fc.stringMatching(/^[a-z]{1,12}$/)
    const line = fc.string({ unit: 'grapheme', maxLength: 40 }).map((text) => text.replace(/[^\p{L}\p{N}\p{P}\p{Zs}]/gu, '').normalize('NFC').trim())
    const time = fc.integer({ min: 1e12, max: 1.7e12 }).map((at) => new Date(at).toISOString())
    const revision = fc.record({ title: line.map((text) => text || 'x'), tags: fc.uniqueArray(word, { maxLength: 4 }).map((tags) => tags.sort()), words: line.map((text) => text || 'x'), summary: line, at: time, same: fc.boolean(), deleted: fc.boolean(), hidden: fc.boolean(), by: fc.integer({ min: 1, max: 3 }) })
    const pages = fc.uniqueArray(fc.record({ address: fc.tuple(fc.option(word, { nil: '' }), word).map(([category, name]) => (category ? `${category}:${name}` : name)), revisions: fc.array(revision, { minLength: 1, maxLength: 6 }) }), { selector: ({ address }) => address, maxLength: 8 })
    await fc.assert(fc.asyncProperty(pages, async (pages) => {
      const parts = {
        ...base(), 'people.json': [1, 2, 3].map((person) => ({ person, name: person === 2 ? null : `someone-${person}`, role: null })),
        'pages.jsonl': pages.map(({ address, revisions }, index) => ({ page: index + 1, address, oldAddresses: [], overrides: {}, deletedAt: revisions.at(-1)!.deleted ? revisions.at(-1)!.at : null })),
        'history.jsonl': pages.flatMap(({ address, revisions }, index) => revisions.map(({ title, tags, words, summary, at, same, deleted, hidden, by }, place) => ({
          page: index + 1, number: place + 1, kind: place ? 'edit' : 'create', address, by, approvedBy: null, at, summary, summaryHidden: false, restoredFrom: null, deleted,
          content: same && place ? { sameAs: 1 } : { title, tags, theme: null, document: text(words), license: 'cc0-1.0', hidden },
        }))),
      }
      const archive = await openArchive(await pack(parts), limits)
      const read = await everything(archive)
      await archive.close()
      expect(read.pages).toEqual(parts['pages.jsonl'])
      expect(read.history).toEqual(parts['history.jsonl'])
    }), { numRuns: 40 })
  })
})

describe('an archive with a mistake', () => {
  const change = (name: string, alter: (value: any) => void) => { const parts = base(); alter(parts[name]); return parts }
  const nested = (levels: number) => '[1,'.repeat(levels) + '1' + ']'.repeat(levels)
  const CASES: [string, () => Parts, string | RegExp][] = [
    ['a file is missing', () => { const { 'history.jsonl': _, ...rest } = base(); return rest }, 'history.jsonl is missing.'],
    ['a line is no JSON', () => ({ ...base(), 'pages.jsonl': '{"page": 1' }), 'pages.jsonl, line 1: This is not JSON.'],
    ['a line is not UTF-8', () => ({ ...base(), 'pages.jsonl': Buffer.from([0x22, 0xff, 0x22]) }), 'pages.jsonl, line 1: This is not JSON.'],
    ['a line has another kind of value', () => ({ ...base(), 'pages.jsonl': '[]' }), 'pages.jsonl, line 1: This is not an object.'],
    ['JSON is nested deeply', () => ({ ...base(), 'log.jsonl': `{"at":"2025-01-01T10:00:00.000Z","action":"role","by":1,"target":1,"page":null,"details":{"a":${nested(100_000)}}}` }), /^log.jsonl, line 1/],
    ['a document is nested deeply', () => ({ ...base(), 'history.jsonl': JSON.stringify(REVISION).replace('"Hello."', nested(100_000)) }), /^history.jsonl, line 1/],
    ['there is no wiki name', () => change('wiki.json', (wiki) => { wiki.name = '' }), 'wiki.json, name: This is required.'],
    ['a permission does not exist', () => change('wiki.json', (wiki) => { wiki.settings.permissions.fly = 'owner' }), /^wiki.json, permissions: /],
    ['visitors may edit', () => change('wiki.json', (wiki) => { wiki.settings.permissions.edit = 'visitor' }), /^wiki.json, edit: /],
    ['a category has a right it cannot have', () => change('wiki.json', (wiki) => { wiki.categories = { staff: { manage: 'owner' } } }), /^wiki.json, permissions: /],
    ['a category has a name it cannot have', () => ({ ...base(), 'wiki.json': JSON.stringify(WIKI).replace('"categories":{}', '"categories":{"__proto__":{"view":"owner"}}') }), /^wiki.json, categories: /],
    ['the license is unknown', () => change('wiki.json', (wiki) => { wiki.settings.license = 'mine' }), /^wiki.json, license: /],
    ['the number of approvals is not possible', () => change('wiki.json', (wiki) => { wiki.settings.approvals = -1 }), /^wiki.json, approvals: /],
    ['a role is unknown', () => change('people.json', (people) => { people[0].role = 'operator' }), /^people.json, entry 1, role: /],
    ['people are not counted up', () => change('people.json', (people) => { people.push({ person: 1, name: 'x', role: null }) }), /^people.json, entry 2, person: /],
    ['a name has invisible characters', () => change('people.json', (people) => { people[0].name = 'ma\u0007ra' }), /^people.json, entry 1, name: /],
    ['an address cannot be one', () => change('pages.jsonl', (pages) => { pages[0].address = 'a:b:c' }), /^pages.jsonl, line 1, address: /],
    ['two pages have an address', () => { const parts = base(); parts['pages.jsonl'].push({ ...PAGE, page: 2 }); parts['history.jsonl'].push({ ...REVISION, page: 2 }); return parts }, /^pages.jsonl, line 2, address: /],
    ['an old address belongs to a page', () => change('pages.jsonl', (pages) => { pages[0].oldAddresses = ['start'] }), /^pages.jsonl, line 1, oldAddresses: /],
    ['an old address is there twice', () => change('pages.jsonl', (pages) => { pages[0].oldAddresses = ['a', 'a'] }), /^pages.jsonl, line 1, oldAddresses: /],
    ['a page has no history', () => ({ ...base(), 'history.jsonl': [] }), 'history.jsonl: Page 1 has no versions.'],
    ['a version is left out', () => change('history.jsonl', (history) => { history.push({ ...REVISION, number: 3, kind: 'edit' }) }), 'history.jsonl, line 2: This page has no version 2.'],
    ['a version belongs to no page', () => change('history.jsonl', (history) => { history.push({ ...REVISION, page: 2 }) }), 'history.jsonl, line 2: There is no page 2.'],
    ['the last version has another address', () => change('history.jsonl', (history) => { history[0].address = 'other' }), 'history.jsonl: The last version of page 1 has another address than the page.'],
    ['only the page is deleted', () => change('pages.jsonl', (pages) => { pages[0].deletedAt = '2025-01-01T10:00:00.000Z' }), 'history.jsonl: Page 1 is deleted, but its last version is not.'],
    ['only the last version is deleted', () => change('history.jsonl', (history) => { history[0].deleted = true }), 'history.jsonl: The last version of page 1 is deleted, but the page is not.'],
    ['an author does not exist', () => change('history.jsonl', (history) => { history[0].by = 2 }), 'history.jsonl, line 1, by: There is no person 2.'],
    ['an author is missing', () => change('history.jsonl', (history) => { history[0].by = null }), /^history.jsonl, line 1, by: /],
    ['a time lies in the future', () => change('history.jsonl', (history) => { history[0].at = '2999-01-01T00:00:00.000Z' }), 'history.jsonl, line 1, at: This time lies in the future.'],
    ['a time does not exist', () => change('history.jsonl', (history) => { history[0].at = '2025-02-31T00:00:00.000Z' }), /^history.jsonl, line 1, at: /],
    ['a kind is unknown', () => change('history.jsonl', (history) => { history[0].kind = 'toString' }), /^history.jsonl, line 1, kind: /],
    ['the first version has no content', () => change('history.jsonl', (history) => { history[0].content = { sameAs: 1 } }), /^history.jsonl, line 1, sameAs: /],
    ['a version leads to one that leads on', () => change('history.jsonl', (history) => { history.push({ ...REVISION, number: 2, content: { sameAs: 1 } }, { ...REVISION, number: 3, content: { sameAs: 2 } }) }), /^history.jsonl, line 3, sameAs: /],
    ['a later version is restored', () => change('history.jsonl', (history) => { history[0].restoredFrom = 1 }), /^history.jsonl, line 1, restoredFrom: /],
    ['an element is unknown', () => change('history.jsonl', (history) => { history[0].content.document.children[0].type = 'script' }), 'history.jsonl, line 1, text: There is no element called "script".'],
    ['a link runs a script', () => change('history.jsonl', (history) => { history[0].content.document = text('x', [{ type: 'link', href: 'javascript:alert(1)' }]) }), /^history.jsonl, line 1, text: /],
    ['a title is too long', () => change('history.jsonl', (history) => { history[0].content.title = 'x'.repeat(201) }), /^history.jsonl, line 1, title: /],
    ['a tag is not possible', () => change('history.jsonl', (history) => { history[0].content.tags = ['<b>'] }), /^history.jsonl, line 1, tags: /],
    ['a summary has two lines', () => change('history.jsonl', (history) => { history[0].summary = 'a\nb' }), /^history.jsonl, line 1, summary: /],
    ['the data of an image is missing', () => { const { 'images/map.png': _, ...rest } = base(); return rest }, 'images.jsonl, line 1, file: images/map.png is not in the archive.'],
    ['there is no theme', () => ({ ...base(), 'themes.jsonl': '' }), 'wiki.json, theme: There is no theme 1.'],
    ['the file with the themes is missing', () => { const { 'themes.jsonl': _, ...rest } = base(); return rest }, 'themes.jsonl is missing.'],
    ['a theme has an unknown setting', () => change('themes.jsonl', (themes) => { themes[0].versions[0].values = { '} body': 1 } }), /^themes.jsonl, line 1, values: There is no setting/],
    ['a theme has a value that is not possible', () => change('themes.jsonl', (themes) => { themes[0].versions[0].values = { ink: 'red;}' } }), /^themes.jsonl, line 1, values: /],
    ['the file with the CSS is missing', () => { const { 'theme-css.jsonl': _, ...rest } = base(); return rest }, 'theme-css.jsonl is missing.'],
    ['the CSS is of an unknown theme', () => change('theme-css.jsonl', (css) => { css[0].theme = 2 }), 'theme-css.jsonl, line 1, theme: There is no theme 2.'],
    ['the CSS is of an unknown version', () => change('theme-css.jsonl', (css) => { css[0].version = 2 }), 'theme-css.jsonl, line 1, version: This theme has no version 2.'],
    ['a version has CSS twice', () => change('theme-css.jsonl', (css) => { css.push(css[0]) }), 'theme-css.jsonl, line 2: The lines have to be in the order of themes and versions.'],
    ['the CSS is too long', () => change('theme-css.jsonl', (css) => { css[0].css = 'é'.repeat(50_001) }), 'theme-css.jsonl, line 1, css: This is too long. CSS can have 100 KB.'],
    ['the CSS is damaged', () => change('theme-css.jsonl', (css) => { css[0].css = 'a\0' }), /^theme-css.jsonl, line 1, css: /],
    ['the CSS is not text', () => change('theme-css.jsonl', (css) => { css[0].css = 5 }), /^theme-css.jsonl, line 1, css: /],
    ['a theme has no versions', () => change('themes.jsonl', (themes) => { themes[0].versions = [] }), /^themes.jsonl, line 1, versions: /],
    ['the versions of a theme are not counted up', () => change('themes.jsonl', (themes) => { themes[0].versions[0].number = 2 }), /^themes.jsonl, line 1, number: /],
    ['a theme is by nobody in the archive', () => change('themes.jsonl', (themes) => { themes[0].versions[0].by = 9 }), 'themes.jsonl, line 1, by: There is no person 9.'],
    ['two themes share a name', () => change('themes.jsonl', (themes) => { themes.push({ ...THEME, theme: 2, name: 'STANDARD' }) }), 'themes.jsonl, line 2, name: Another theme already has this name.'],
    ['the wiki has an unknown theme', () => change('wiki.json', (wiki) => { wiki.theme = 2 }), 'wiki.json, theme: There is no theme 2.'],
    ['a category has an unknown theme', () => change('wiki.json', (wiki) => { wiki.categoryThemes = { guide: 2 } }), 'wiki.json, categoryThemes: There is no theme 2.'],
    ['a category with a theme has a name it cannot have', () => change('wiki.json', (wiki) => { wiki.categoryThemes = { 'A B:': 1 } }), /^wiki.json, categoryThemes: /],
    ['a page has an unknown theme', () => change('history.jsonl', (history) => { history[0].content.theme = 2 }), 'history.jsonl, line 1, theme: There is no theme 2.'],
    ['the menu runs a script', () => change('wiki.json', (wiki) => { wiki.menu = [{ label: 'x', to: 'javascript:alert(1)' }] }), /^wiki.json, menu: "x" needs /],
    ['the menu is no list', () => change('wiki.json', (wiki) => { wiki.menu = 'x' }), 'wiki.json, menu: This is not a menu.'],
    ['an element has a name that code cannot have', () => change('elements.jsonl', (elements) => { elements[0].name = 'Own Card' }), 'elements.jsonl, line 1, name: This cannot be the name of an element.'],
    ['two elements share a name', () => change('elements.jsonl', (elements) => { elements.push({ ...ELEMENT, element: 2 }) }), 'elements.jsonl, line 2, name: Another element is or was called card.'],
    ['an element had the name of another', () => change('elements.jsonl', (elements) => { elements.push({ ...ELEMENT, element: 2, name: 'box', formerNames: ['old', 'card'] }) }), 'elements.jsonl, line 2, formerNames: Another element is or was called card.'],
    ['an element has no versions', () => ({ ...base(), 'element-versions.jsonl': '' }), 'element-versions.jsonl: Element 1 has no versions.'],
    ['a version belongs to no element', () => change('element-versions.jsonl', (versions) => { versions[0].element = 2 }), 'element-versions.jsonl, line 1, element: There is no element 2.'],
    ['a version of an element is missing', () => change('element-versions.jsonl', (versions) => { versions[0].number = 2 }), 'element-versions.jsonl, line 1: This element has no version 1.'],
    ['an element has no label', () => change('element-versions.jsonl', (versions) => { versions[0].label = '' }), 'element-versions.jsonl, line 1, label: This is required.'],
    ['a field is of no kind', () => change('element-versions.jsonl', (versions) => { versions[0].fields = [{ ...FIELD, kind: 'script' }] }), /^element-versions.jsonl, line 1, fields: /],
    ['an element shows a field it does not have', () => change('element-versions.jsonl', (versions) => { versions[0].document = { version: 1, children: [{ type: 'show', settings: { when: 'age' }, children: text('x').children }] } }), /^element-versions.jsonl, line 1, document: .*age/],
    ['an element has something that does not exist', () => change('element-versions.jsonl', (versions) => { versions[0].document = { version: 1, children: [{ type: 'script' }] } }), /^element-versions.jsonl, line 1, document: /],
    ['an element leads to a script', () => change('element-versions.jsonl', (versions) => { versions[0].document = text('x', [{ type: 'link', href: 'javascript:alert(1)' }]) }), /^element-versions.jsonl, line 1, document: /],
    ['the CSS of an element is no text', () => change('element-versions.jsonl', (versions) => { versions[0].css = null }), 'element-versions.jsonl, line 1, css: This is not text.'],
    ['an element is in itself', () => change('element-versions.jsonl', (versions) => { versions[0].document = { version: 1, children: [{ type: 'own:card' }] } }), 'elements.jsonl, line 1: This element contains itself, directly or through another one.'],
    ['elements are in each other, by a former name', () => ({
      ...base(), 'elements.jsonl': [{ ...ELEMENT, formerNames: ['old'] }, { ...ELEMENT, element: 2, name: 'frame' }],
      'element-versions.jsonl': ['frame', 'old'].map((name, index) => ({ ...ELEMENT_VERSION, element: index + 1, document: { version: 1, children: [{ type: `own:${name}` }] } })),
    }), 'elements.jsonl, line 1: This element contains itself, directly or through another one.'],
    ['two images share their data', () => change('images.jsonl', (images) => { images.push({ ...IMAGE, image: 2, name: 'other.png' }) }), /^images.jsonl, line 2, file: /],
    ['an image is somewhere else', () => change('images.jsonl', (images) => { images[0].versions[0].file = 'wiki.json' }), /^images.jsonl, line 1, file: /],
    ['two images share a name', () => ({ ...change('images.jsonl', (images) => { images.push({ ...IMAGE, image: 2, versions: [{ ...VERSION, file: 'images/b.png' }] }) }), 'images/b.png': 'x' }), /^images.jsonl, line 2, name: /],
    ['an image name is a path', () => change('images.jsonl', (images) => { images[0].name = '../map.png' }), /^images.jsonl, line 1, name: /],
    ['an image has another ending', () => change('images.jsonl', (images) => { images[0].name = 'map.svg' }), /^images.jsonl, line 1, name: /],
    ['an image has no versions', () => change('images.jsonl', (images) => { images[0].versions = [] }), /^images.jsonl, line 1, versions: /],
    ['an image belongs to no page', () => change('images.jsonl', (images) => { images[0].page = 7 }), 'images.jsonl, line 1, page: There is no page 7.'],
    ['an action is unknown', () => change('log.jsonl', (log) => { log[0].action = 'constructor' }), /^log.jsonl, line 1, action: /],
    ['an action belongs to the installation', () => change('log.jsonl', (log) => { log[0].action = 'account-suspended' }), /^log.jsonl, line 1, action: /],
    ['details have a strange key', () => ({ ...base(), 'log.jsonl': JSON.stringify(ENTRY).replace('"from"', '"__proto__"') }), /^log.jsonl, line 1, details: /],
    ['details hold an object', () => change('log.jsonl', (log) => { log[0].details = { from: { toString: 1 } } }), /^log.jsonl, line 1, details: /],
    ['details pretend to be something else', () => change('log.jsonl', (log) => { log[0].details = { operator: true } }), /^log.jsonl, line 1, details: /],
    ['settings changed without two values', () => change('log.jsonl', (log) => { log[0] = { ...ENTRY, action: 'settings', details: { name: 'x' } } }), /^log.jsonl, line 1, details: /],
    ['a block ends at no time', () => change('log.jsonl', (log) => { log[0] = { ...ENTRY, action: 'blocked', details: { until: 'x' } } }), /^log.jsonl, line 1, details: /],
  ]
  test.each(CASES)('is refused if %s', async (_, parts, expected) => {
    const [code, ...problems] = await flaws(await pack(parts()))
    expect(code).toBe('archive-invalid')
    expect(problems[0]).toEqual(typeof expected === 'string' ? expected : expect.stringMatching(expected))
    expect(problems[0]!.length).toBeLessThan(500)
  })

  test('says what is wrong in up to 20 places', async () => {
    const pages = Array.from({ length: 50 }, (_, index) => ({ ...PAGE, page: index + 1, address: '-' }))
    const [, ...problems] = await flaws(await pack({ ...base(), 'pages.jsonl': pages }))
    expect(problems).toHaveLength(20)
    expect(problems[19]).toMatch(/line 20/)
  })

  test('is refused if it comes from a later version', async () => {
    expect(await flaws(await pack({ 'wiki.json': { format: 5, everything: 'else' } }))).toEqual(['archive-newer'])
  })
})

describe('an archive made to do harm', () => {
  const DAMAGED = ['archive-invalid', 'This is not a ZIP file, or it is damaged.']
  /** Changes a place in the list of contents at the end of an archive. */
  async function patch(parts: Parts, name: string, offset: number, change: (data: Buffer, at: number) => void): Promise<string> {
    const path = await pack(parts)
    const data = await readFile(path)
    const at = data.lastIndexOf(name) - 46
    change(data, at + offset)
    await writeFile(path, data)
    return path
  }

  test('cannot fill the memory', async () => {
    const before = process.memoryUsage().rss
    expect(await flaws(await pack({ ...base(), 'history.jsonl': Buffer.alloc(200_000_000, 0x20) }))).toEqual(['archive-invalid', 'history.jsonl, line 1: This line is too long.'])
    expect(process.memoryUsage().rss - before).toBeLessThan(300_000_000)
  })

  test('cannot unpack to more than is allowed, whatever it says', async () => {
    const parts = { ...base(), 'log.jsonl': `${JSON.stringify(ENTRY)}\n`.repeat(1000) }
    expect(await flaws(await pack(parts), { text: 100_000 })).toEqual(['archive-too-large'])
    // 100 GB cannot be written in the field for the size, but the largest value of it is enough here.
    expect(await flaws(await patch(parts, 'log.jsonl', 24, (data, at) => data.writeUInt32LE(0xfffffff0, at)), { text: 1e9 })).toEqual(['archive-too-large'])
    expect(await flaws(await patch(parts, 'log.jsonl', 24, (data, at) => data.writeUInt32LE(1000, at)))).toEqual(DAMAGED)
    expect(await flaws(await patch(parts, 'log.jsonl', 24, (data, at) => data.writeUInt32LE(data.readUInt32LE(at) + 1, at)))).toEqual(DAMAGED)
  })

  test.each([
    ['too many people', { people: 0 }], ['a large image', { image: 5 }], ['many images', { images: 5 }], ['many entries', { entries: 3 }], ['many pages', { pages: 0 }], ['many versions', { revisions: 0 }], ['many versions of themes', { themeVersions: 0 }], ['many versions of elements', { elementVersions: 0 }], ['many versions of images', { imageVersions: 0 }], ['many entries in the log', { log: 0 }],
  ])('cannot have %s', async (_, other) => expect(await flaws(await pack(base()), other)).toEqual(['archive-too-large']))

  test('cannot have more themes than a wiki can', async () => {
    const themes = (count: number) => Array.from({ length: count }, (_, index) => ({ ...THEME, theme: index + 1, name: `Theme ${index}` }))
    expect(await flaws(await pack({ ...base(), 'themes.jsonl': themes(50) }))).toEqual([])
    expect(await flaws(await pack({ ...base(), 'themes.jsonl': themes(51) }))).toEqual(['archive-too-large'])
  })

  test('cannot have more elements than a wiki can', async () => {
    const elements = (count: number) => ({
      ...base(), 'elements.jsonl': Array.from({ length: count }, (_, index) => ({ ...ELEMENT, element: index + 1, name: `card-${index}` })),
      'element-versions.jsonl': Array.from({ length: count }, (_, index) => ({ ...ELEMENT_VERSION, element: index + 1 })),
    })
    expect(await flaws(await pack(elements(200)))).toEqual([])
    expect(await flaws(await pack(elements(201)))).toEqual(['archive-too-large'])
    expect(await flaws(await pack({ ...base(), 'elements.jsonl': [{ ...ELEMENT, formerNames: Array.from({ length: 100_000 }, (_, index) => `old-${index}`) }] }))).toEqual(['archive-too-large'])
  })

  test('cannot have a million old addresses, on one page or on many', async () => {
    const addresses = (from: number, count: number) => Array.from({ length: count }, (_, index) => `a${(from + index).toString(36)}`)
    expect(await flaws(await pack({ ...base(), 'pages.jsonl': [{ ...PAGE, oldAddresses: addresses(0, 1_000_000) }] }))).toEqual(['archive-too-large'])
    const pages = [0, 1, 2].map((index) => ({ ...PAGE, page: index + 1, address: `p${index}`, oldAddresses: addresses(index * 10, 10) }))
    expect(await flaws(await pack({ ...base(), 'pages.jsonl': pages }), { addresses: 29 })).toEqual(['archive-too-large'])
  })

  test('cannot have a million entries', async () => {
    const path = join(folder, 'many.zip')
    const count = 1_000_000
    const entry = Buffer.alloc(47)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(1, 28)
    entry.write('x', 46)
    const end = Buffer.alloc(56 + 20 + 22)
    end.writeUInt32LE(0x06064b50, 0)
    end.writeBigUInt64LE(44n, 4)
    end.writeBigUInt64LE(BigInt(count), 24)
    end.writeBigUInt64LE(BigInt(count), 32)
    end.writeBigUInt64LE(BigInt(count * 47), 40)
    end.writeUInt32LE(0x07064b50, 56)
    end.writeBigUInt64LE(BigInt(count * 47), 64)
    end.writeUInt32LE(1, 72)
    end.writeUInt32LE(0x06054b50, 76)
    end.fill(0xff, 84, 96)
    await writeFile(path, Buffer.concat([Buffer.alloc(count * 47, entry), end]))
    expect(await flaws(path)).toEqual(['archive-too-large'])
  })

  test('cannot use names that lead elsewhere', async () => {
    for (const name of ['../up', '/root', 'a/../b', 'C:\\x']) {
      const placeholder = 'x'.repeat(name.length)
      const path = await pack({ ...base(), [placeholder]: 'x' })
      const data = await readFile(path)
      await writeFile(path, Buffer.from(data.toString('latin1').replaceAll(placeholder, name), 'latin1'))
      expect(await flaws(path), name).toEqual(DAMAGED)
    }
  })

  test('cannot have a name twice, links, or parts that overlap', async () => {
    const path = await pack({ ...base(), 'images/mop.png': 'x' })
    const data = await readFile(path)
    await writeFile(path, Buffer.from(data.toString('latin1').replaceAll('images/mop.png', 'images/map.png'), 'latin1'))
    expect(await flaws(path)).toEqual(['archive-invalid', 'images/map.png is in the archive twice.'])
    expect(await flaws(await pack(base(), { mode: { 'images/map.png': 0o120777 } }))).toEqual(['archive-invalid', 'images/map.png is not a file.'])
    const two = await pack({ ...base(), 'images/b.png': 'not checked here' }, { store: true })
    const bytes = await readFile(two)
    const [a, b] = ['images/map.png', 'images/b.png'].map((name) => bytes.lastIndexOf(name) - 46 + 42)
    bytes.copy(bytes, b!, a!, a! + 4)
    await writeFile(two, bytes)
    expect(await flaws(two)).toEqual(DAMAGED)
  })

  test('is refused if something is missing from it or it is something else', async () => {
    const data = await readFile(good)
    for (const other of [data.subarray(0, data.length / 2), data.subarray(1000), Buffer.from('Hello'), Buffer.alloc(0), Buffer.alloc(5000)]) {
      const path = join(folder, 'other.zip')
      await writeFile(path, other)
      expect(await flaws(path)).toEqual(DAMAGED)
    }
  })

  test('with changed bytes is read or refused', async () => {
    const data = await readFile(good)
    const before = process.memoryUsage().rss
    let most = 0
    let seed = 7
    const random = (below: number) => { seed = (seed * 48_271) % 2_147_483_647; return seed % below }
    const results = new Map<string, number>()
    for (let round = 0; round < 2000; round++) {
      const copy = Buffer.from(data)
      // Half of the changes are in the list of contents, where they matter most.
      for (let change = 0; change <= random(4); change++) copy[round % 2 ? random(copy.length) : copy.length - 1 - random(6000)] = random(256)
      const path = join(folder, 'changed.zip')
      await writeFile(path, copy)
      const [code = 'fine'] = await flaws(path)
      results.set(code, (results.get(code) ?? 0) + 1)
      most = Math.max(most, process.memoryUsage().rss)
    }
    expect([...results.keys()].filter((code) => !['fine', 'archive-invalid', 'archive-too-large', 'archive-newer'].includes(code))).toEqual([])
    expect(results.get('archive-invalid')).toBeGreaterThan(500)
    expect(most - before).toBeLessThan(300_000_000)
  }, 120_000)
})
