import { createWriteStream } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { ZipFile } from 'yazl'
import type { Actor, Core } from '../src/index.ts'
import { content, createWorld, picture, problem, type World } from './setup.ts'
import { json, readZip } from './zip.ts'

let world: World
let core: Core
let ana: Actor
let bea: Actor
let from: string
let to: string
let folder: string
let path: string
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'wikistead-theme-file-test-'))
  path = join(folder, 'theme.zip')
  world = await createWorld()
  core = world.core
  ana = await world.person('ana')
  bea = await world.person('bea')
  from = (await core.wikis.create(ana, { name: 'Skerry', address: 'skerry', preset: 'open' })).id
  to = (await core.wikis.create(bea, { name: 'Harrow', address: 'harrow', preset: 'open' })).id
})
afterEach(async () => {
  await world.close()
  await rm(folder, { recursive: true })
})

const CSS = '/* banner.png */\r\n.ws-sheet { background: url(Banner.PNG) }\n.ws-box { background: image-set("rocks.png" 1x, url("banner.png") 2x) }\n.ws-page { --x: url(rocks.png); content: "banner.png" }\n'

const upload = async (actor: Actor, wikiId: string, name: string, width: number, description = '') =>
  core.files.upload(actor, wikiId, { pageId: null, name, description, data: await picture({ width }), replace: false })
async function themeOf(actor: Actor, wikiId: string, values: object, css: string): Promise<string> {
  const [theme] = (await core.themes.list(actor, wikiId)).themes
  await core.themes.publish(actor, wikiId, theme!.id, { values: values as never, css, base: theme!.versionId, note: '' })
  return theme!.id
}
async function save(actor: Actor, wikiId: string, theme: string): Promise<string> {
  const { name, data } = await core.themes.writeFile(actor, wikiId, theme)
  await pipeline(data, createWriteStream(path))
  return name
}
async function prepare(): Promise<string> {
  await upload(ana, from, 'banner.png', 40, 'A cliff')
  await upload(ana, from, 'rocks.png', 41)
  await upload(ana, from, 'logo.png', 42)
  return themeOf(ana, from, { ink: '#112233', logo: 'logo.png' }, CSS)
}
/** Writes a ZIP by hand. */
async function zip(files: Record<string, string | Buffer>): Promise<string> {
  const file = new ZipFile()
  for (const [name, data] of Object.entries(files)) file.addBuffer(Buffer.from(data as string), name)
  file.end()
  await pipeline(file.outputStream, createWriteStream(path))
  return path
}
const about = (more: object = {}) => JSON.stringify({ format: 1, name: 'Cliff', values: {}, css: '', images: {}, ...more })
const names = async (actor: Actor, wikiId: string) => (await core.files.list(actor, wikiId, {})).files.map(({ name }) => name)

test('a theme moves to another wiki with its CSS and images', async () => {
  const theme = await prepare()
  await core.themes.change(ana, from, theme, { name: 'Tall Cliff' })
  expect(await core.themes.describeFile(ana, from, theme)).toMatchObject({ name: 'Tall Cliff', images: ['banner.png', 'logo.png', 'rocks.png'], left: [], draft: false })
  expect(await save(ana, from, theme)).toBe('tall-cliff.theme.zip')
  const files = await readZip(path)
  expect([...files.keys()].sort()).toEqual(['README.txt', 'images/banner.png', 'images/logo.png', 'images/rocks.png', 'theme.json'])
  expect(json(files, 'theme.json')).toEqual({ format: 1, name: 'Tall Cliff', values: { ink: '#112233', logo: 'logo.png' }, css: CSS.replaceAll('\r\n', '\n'), images: { 'banner.png': 'A cliff', 'logo.png': '', 'rocks.png': '' } })

  await upload(bea, to, 'banner.png', 60)
  await upload(bea, to, 'banner-2.png', 61)
  const before = await core.wikis.open(null, to)
  const opened = await core.themes.openFile(bea, to, path, '')
  expect(opened).toEqual({ id: expect.any(String), renamed: { 'banner.png': 'banner-3.png' }, problems: [] })
  expect(await names(bea, to)).toEqual(['banner-2.png', 'banner-3.png', 'banner.png', 'logo.png', 'rocks.png'])
  expect(await core.files.find(bea, to, 'banner-3.png')).toMatchObject({ description: 'A cliff', width: 40 })
  const { theme: added, draft, images } = await core.themes.edit(bea, to, opened.id)
  expect(added).toMatchObject({ name: 'Tall Cliff', number: 1, values: {}, css: '' })
  expect(draft).toMatchObject({ values: { ink: '#112233', logo: 'logo.png' } })
  expect(draft!.css).toBe('/* banner.png */\n.ws-sheet { background: url("banner-3.png") }\n.ws-box { background: image-set("rocks.png" 1x, url("banner-3.png") 2x) }\n.ws-page { --x: url(rocks.png); content: "banner.png" }\n')
  expect(images).toEqual({ 'logo.png': 'ok', 'banner-3.png': 'ok', 'rocks.png': 'ok' })

  // Readers see nothing of it yet. Published, it gives the same style sheet, except for the new name.
  expect(await core.wikis.open(null, to)).toEqual(before)
  await core.themes.publish(bea, to, opened.id, { values: draft!.values, css: draft!.css, base: added.versionId, note: '' })
  const sheet = async (actor: Actor, wikiId: string, id: string) => (await core.themes.css(wikiId, (await core.themes.edit(actor, wikiId, id)).theme.versionId))!.css
  expect((await sheet(bea, to, opened.id)).replaceAll('banner-3.png', 'banner.png')).toBe((await sheet(ana, from, theme)).replaceAll('Banner.PNG', 'banner.png'))
  expect((await core.log.list(bea, to, {})).entries.map(({ action }) => action)).toContain('theme-added')
})

test('opening a file again adds no second copy of an image', async () => {
  await save(ana, from, await prepare())
  await core.themes.openFile(bea, to, path, '')
  const files = await world.storedFiles()
  world.pass({ seconds: 1 })
  const again = await core.themes.openFile(bea, to, path, '')
  expect(again.renamed).toEqual({})
  expect(await names(bea, to)).toEqual(['banner.png', 'logo.png', 'rocks.png'])
  await expect(core.themes.openFile(bea, to, path, 'Standard')).rejects.toEqual(problem('invalid', { field: 'name' }))
  await core.cleanUp()
  expect(await world.storedFiles()).toBe(files)
  // A name from the file gets a number if it is taken. One that someone typed does not.
  expect((await core.themes.list(bea, to)).themes.map(({ name }) => name).sort()).toEqual(['Standard', 'Standard 2', 'Standard 3'])
  // The same picture under another name is used as well.
  await core.files.delete(bea, (await core.files.find(bea, to, 'rocks.png')).id)
  await upload(bea, to, 'pile.png', 41)
  expect((await core.themes.openFile(bea, to, path, '')).renamed).toEqual({ 'rocks.png': 'pile.png' })
})

test('images that not every reader may see are left out', async () => {
  const theme = await prepare()
  const { id } = await core.pages.create(ana, from, { category: 'staff', name: 'x' }, content('x'))
  await core.files.delete(ana, (await core.files.find(ana, from, 'rocks.png')).id)
  await core.files.upload(ana, from, { pageId: id, name: 'rocks.png', description: '', data: await picture({ width: 41 }), replace: false })
  await core.files.delete(ana, (await core.files.find(ana, from, 'banner.png')).id)
  await world.db.execute(`update pages set overrides = '{"view":"admin"}' where name = 'x'`)
  expect(await core.themes.describeFile(ana, from, theme)).toMatchObject({ images: ['logo.png'], left: [{ name: 'banner.png', state: 'missing' }, { name: 'rocks.png', state: 'limited' }] })
  await save(ana, from, theme)
  expect([...(await readZip(path)).keys()].filter((name) => name.startsWith('images/'))).toEqual(['images/logo.png'])
})

test('a file that is wrong is refused with a reason and leaves nothing behind', async () => {
  const image = await picture({ width: 30 })
  const many = Object.fromEntries(Array.from({ length: 31 }, (_, index) => [`images/a${index}.png`, image]))
  const wrong: [string, () => Promise<unknown>, string][] = [
    ['no ZIP', () => writeFile(path, 'hello'), 'not a ZIP'],
    ['nothing in it', () => zip({ 'x.txt': 'x' }), 'theme.json is missing'],
    ['no JSON', () => zip({ 'theme.json': '{' }), 'theme.json'],
    ['a list', () => zip({ 'theme.json': '[]' }), 'theme.json'],
    ['a later format', () => zip({ 'theme.json': about({ format: 2 }) }), 'newer version'],
    ['an unknown setting', () => zip({ 'theme.json': about({ values: { nothing: 1 } }) }), 'nothing'],
    ['no CSS', () => zip({ 'theme.json': about({ css: 3 }) }), 'css'],
    ['no name', () => zip({ 'theme.json': about({ name: '' }) }), 'name'],
    ['too much CSS', () => zip({ 'theme.json': about({ css: 'a'.repeat(100_001) }) }), 'long'],
    ['31 images', () => zip({ 'theme.json': about(), ...many }), '30'],
    ['a picture that is none', () => zip({ 'theme.json': about({ values: { logo: 'a.png' }, css: 'p { background: url(b.png) }' }), 'images/a.png': image, 'images/b.png': '<svg/>' }), 'images/b.png'],
    ['two images with one name', () => zip({ 'theme.json': about({ values: { logo: 'a.png' } }), 'images/a.png': image, 'images/A.PNG': image }), 'a.png'],
    ['a path that leads out', async () => {
      await zip({ 'theme.json': about(), 'zz/x': 'x' })
      await writeFile(path, Buffer.from((await readFile(path)).toString('latin1').replaceAll('zz/x', '../x'), 'latin1'))
    }, 'damaged'],
    ['a damaged image', async () => {
      await zip({ 'theme.json': about({ values: { logo: 'a.png' } }), 'images/a.png': image })
      const data = await readFile(path)
      data[data.indexOf('images/a.png') + 40]! ^= 255
      await writeFile(path, data)
    }, 'damaged'],
  ]
  const files = await world.storedFiles()
  for (const [what, write, reason] of wrong) {
    await write()
    await expect(core.themes.openFile(bea, to, path, ''), what).rejects.toEqual(problem('theme-file-invalid', { field: 'file', message: expect.stringContaining(reason) }))
  }
  world.pass({ hours: 2 })
  await core.cleanUp()
  expect(await world.storedFiles()).toBe(files)
  expect((await core.themes.list(bea, to)).themes).toHaveLength(1)
  expect(await names(bea, to)).toEqual([])
})

test('CSS with a mistake opens as a draft, and images nobody names stay out', async () => {
  await zip({ 'theme.json': about({ values: { logo: 'gone.png' }, css: 'p { top: 0 }\n@import "x";' }), 'images/spare.png': await picture({ width: 30 }) })
  const { id, problems } = await core.themes.openFile(bea, to, path, 'Mine')
  expect(problems).toEqual([expect.objectContaining({ line: 2 })])
  expect(await core.themes.edit(bea, to, id)).toMatchObject({ theme: { name: 'Mine' }, problems: [{ line: 2 }], images: { 'gone.png': 'missing' } })
  expect(await names(bea, to)).toEqual([])
})

test('a file counts towards the storage of the wiki', async () => {
  await save(ana, from, await prepare())
  await upload(bea, to, 'x.png', 50)
  await world.db.execute(`update file_versions set stored_bytes = 49999999 where wiki_id = '${to}'`)
  const files = await world.storedFiles()
  await expect(core.themes.openFile(bea, to, path, '')).rejects.toEqual(problem('storage-full'))
  await core.cleanUp()
  expect(await world.storedFiles()).toBe(files)
})
