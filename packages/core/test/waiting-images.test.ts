import { schema } from '@wikistead/db'
import { parseMarkup } from '@wikistead/markup'
import { coreRegistry } from '@wikistead/document'
import { eq } from 'drizzle-orm'
import sharp from 'sharp'
import { afterEach, beforeAll, beforeEach, expect, test } from 'vitest'
import type { Actor, Core, Role } from '../src/index.ts'
import { appoint, at, cast, content, createWorld, override, problem, tally, type World } from './setup.ts'

let picture: Buffer
let other: Buffer
let world: World
let files: Core['files']
let waiting: Core['waiting']
let ana: Actor
let bea: Actor
let mod: Actor
let wikiId: string
beforeAll(async () => {
  picture = await sharp({ create: { width: 30, height: 20, channels: 3, background: 'teal' } }).png().toBuffer()
  other = await sharp({ create: { width: 60, height: 20, channels: 3, background: 'red' } }).png().toBuffer()
})
async function setUp(options: Parameters<typeof createWorld>[0] = {}) {
  world = await createWorld({ approval: true, ...options })
  ;({ files, waiting } = world.core)
  ana = await world.person('ana')
  wikiId = (await world.core.wikis.create(ana, { name: 'Skerry', address: 'skerry', preset: 'members' })).id
  bea = await appoint(world, wikiId, await world.person('bea'), 'member')
  mod = await appoint(world, wikiId, await world.person('mod'), 'moderator')
}
beforeEach(() => setUp())
afterEach(() => world.close())

const upload = (name: string, actor: Actor = bea, more: Partial<Parameters<Core['files']['upload']>[2]> = {}) => {
  world.pass({ seconds: 1 })
  return files.upload(actor, wikiId, { pageId: null, name, description: 'A map', data: picture, replace: false, ...more })
}
const open = (address: string, signed = true) => {
  const url = new URL(address)
  return files.open(url.pathname.slice(1), signed ? { until: url.searchParams.get('until') ?? undefined, sign: url.searchParams.get('sign') ?? undefined } : {})
}
const close = async (file: Awaited<ReturnType<typeof open>>) => { file?.stream.destroy(); return file }
const queue = async (actor: Actor = mod) => (await waiting.list(actor, wikiId, {})).changes
const resolve = async (actor: Actor | null, name: string, options = {}) => (await files.resolve(actor, wikiId, [name], options)).get(name) ?? null
const withImages = (...names: string[]) => {
  const result = parseMarkup(names.map((name) => `![x](${name})`).join('\n\n'), coreRegistry)
  if (!result.ok) throw new Error(JSON.stringify(result.problems))
  return { title: 'Bay', tags: [], theme: null, summary: '', document: result.document }
}

test('a waiting image is shown to its author and moderators only', async () => {
  const people = await cast(world, wikiId)
  const image = await upload('map.png', people.member!)
  expect(image).toMatchObject({ waiting: true, name: 'map.png', width: 30 })
  expect(new URL(image.url).pathname).toMatch(/^\/waiting\//)
  expect(await close(await open(image.url))).toMatchObject({ type: 'image/png', public: false })
  expect(await open(image.url, false)).toBeNull()
  const change = (await queue())[0]!
  expect(change).toMatchObject({ kind: 'upload', title: 'map.png', page: null })
  for (const [role, person] of Object.entries(people) as [Role, Actor | null][]) {
    const isAuthor = person === people.member
    const moderates = ['moderator', 'admin', 'owner'].includes(role)
    expect([role, await resolve(person, 'map.png') !== null]).toEqual([role, isAuthor])
    expect([role, await resolve(person, 'map.png', { change: change.id }) !== null]).toEqual([role, isAuthor || moderates])
    expect((await files.list(person, wikiId, {})).files).toEqual([])
    await expect(files.find(person, wikiId, 'map.png')).rejects.toEqual(problem('no-file'))
    expect(JSON.stringify(await world.core.history.changes(person, wikiId, {}))).not.toContain('map.png')
    if (moderates) expect((await waiting.read(person, change.id)).images).toMatchObject([{ id: change.id, name: 'map.png', description: 'A map', replaces: null }])
  }
  expect(await resolve(people.member!, 'map.png', { published: true })).toBeNull()
})

test('a taken name is refused, and one\'s own waiting image can be replaced', async () => {
  await upload('map.png', ana)
  await expect(upload('map.png')).rejects.toEqual(problem('file-exists', { details: { name: 'map.png', mayReplace: false } }))
  // Someone else's waiting image does not take the name, or people could find out about it.
  await upload('bay.png')
  await upload('bay.png', await appoint(world, wikiId, await world.person('dee'), 'member'))
  await expect(upload('bay.png')).rejects.toEqual(problem('file-exists', { details: { name: 'bay.png', mayReplace: true } }))
  await world.core.cleanUp()
  const stored = await world.storedFiles()
  const again = await upload('bay.png', bea, { data: other, replace: true })
  expect(again).toMatchObject({ width: 60 })
  await world.core.cleanUp()
  expect(await world.storedFiles()).toBe(stored)
  expect((await queue(bea)).map(({ version }) => version)).toEqual([2])
})

test('is put on the wiki by approving', async () => {
  const image = await upload('map.png')
  const [change] = await queue()
  await waiting.approve(mod, change!.id, { version: 1 })
  expect(await files.find(null, wikiId, 'map.png')).toMatchObject({ uploadedBy: { name: 'bea' }, description: 'A map', width: 30 })
  expect(await open(image.url)).toBeNull()
  const [version] = await world.db.select().from(schema.fileVersions)
  expect(version).toMatchObject({ authorId: bea.accountId, approvedBy: mod.accountId, kind: 'upload' })
  await world.core.cleanUp()
  expect(await world.storedFiles()).toBe(1)
})

test('a new version waits, too', async () => {
  await world.db.update(schema.wikis).set({ approvals: 0 })
  await upload('map.png')
  await world.db.update(schema.wikis).set({ approvals: 3 })
  await upload('map.png', bea, { data: other, replace: true, description: '' })
  const [change] = await queue()
  expect(change).toMatchObject({ kind: 'replace' })
  expect((await waiting.read(mod, change!.id)).images[0]!.replaces).toContain('map.png')
  expect(await resolve(null, 'map.png')).toMatchObject({ width: 30 })
  expect(await resolve(bea, 'map.png')).toMatchObject({ width: 60 })
  await waiting.approve(mod, change!.id, { version: 1 })
  expect(await files.find(null, wikiId, 'map.png')).toMatchObject({ width: 60, description: 'A map' })
})

test('a page is approved together with its images, or not at all', async () => {
  await upload('one.png')
  await upload('two.png')
  await upload('unused.png')
  world.pass({ seconds: 1 })
  await world.core.pages.create(bea, wikiId, at('bay'), withImages('one.png', 'two.png'))
  const page = (await queue()).find(({ kind }) => kind === 'create')!
  const { images } = await waiting.read(mod, page.id)
  expect(images.map(({ name }) => name)).toEqual(['one.png', 'two.png'])
  await upload('two.png', bea, { data: other, replace: true })
  await expect(waiting.approve(mod, page.id, { version: 1, images })).rejects.toEqual(problem('change-outdated'))
  expect(await queue()).toHaveLength(4)
  expect((await files.list(null, wikiId, {})).files).toEqual([])
  await waiting.approve(mod, page.id, { version: 1, images: (await waiting.read(mod, page.id)).images })
  expect((await files.list(null, wikiId, {})).files.map(({ name }) => name)).toEqual(['one.png', 'two.png'])
  expect(await queue()).toMatchObject([{ title: 'unused.png' }])
})

test('the name can be taken before the approval', async () => {
  await upload('map.png')
  world.pass({ seconds: 1 })
  await world.core.pages.create(bea, wikiId, at('bay'), withImages('map.png'))
  await upload('map.png', ana)
  const [image, page] = await queue()
  await expect(waiting.approve(mod, image!.id, { version: 1 })).rejects.toEqual(problem('file-exists'))
  await expect(waiting.approve(mod, page!.id, { version: 1, images: [image!] })).rejects.toEqual(problem('file-exists'))
  expect((await world.core.pages.find(null, wikiId, at('bay'))).kind).toBe('missing')
  expect(await tally(3, () => waiting.approve(mod, page!.id, { version: 1 }))).toEqual({ ok: 1, 'no-change': 2 })
})

test('images follow the page they were uploaded for', async () => {
  const pageId = (await world.core.pages.create(ana, wikiId, at('tides'), content('x'))).id
  const { url } = await upload('map.png', bea, { pageId })
  await override(world, wikiId, { page: pageId }, { view: 'admin' })
  expect(await queue()).toEqual([])
  expect(await resolve(bea, 'map.png')).toBeNull()
  await world.core.pages.delete(ana, pageId, '')
  await world.core.pages.removeForever(ana, pageId)
  expect(await open(url)).toBeNull()
  await world.core.cleanUp()
  expect(await world.storedFiles()).toBe(0)
})

test('data disappears when the change does, and counts toward the limit until then', async () => {
  await world.close()
  await setUp({ wikiStorage: picture.length + 100 })
  await upload('a.png')
  await expect(upload('b.png')).rejects.toEqual(problem('storage-full'))
  await waiting.withdraw(bea, (await queue())[0]!.id)
  await world.core.cleanUp()
  expect(await world.storedFiles()).toBe(0)
  await upload('b.png')
  await waiting.decline(mod, (await queue())[0]!.id, { version: 1, reason: '' })
  await expect(upload('c.png')).rejects.toEqual(problem('storage-full'))
  world.pass({ days: 31 })
  await world.core.cleanUp()
  await world.core.cleanUp()
  expect(await world.storedFiles()).toBe(0)
  await upload('d.png')
  await world.core.accounts.remove((await world.signIn('bea')).actor, 'a quiet harbour')
  await world.core.cleanUp()
  expect(await world.storedFiles()).toBe(0)
})

test('an image is not forgotten because a page is sent in its place', async () => {
  const pageId = (await world.core.pages.create(ana, wikiId, at('tides'), content('x'))).id
  await upload('map.png')
  const { id, version } = (await queue())[0]!
  await world.core.pages.save(bea, pageId, { ...content('x'), base: 1, own: { id, version } })
  await world.core.pages.save(bea, pageId, { ...content('y'), base: 1, own: { id, version } })
  expect((await queue()).map(({ kind }) => kind).sort()).toEqual(['edit', 'upload'])
})

test('newcomers cannot delete or restore images', async () => {
  await world.db.update(schema.wikis).set({ approvals: 0 })
  const { id } = await upload('map.png')
  await world.db.update(schema.wikis).set({ approvals: 3 }).where(eq(schema.wikis.id, wikiId))
  await expect(files.delete(bea, id)).rejects.toEqual(problem('newcomer'))
  await expect(files.restore(bea, id, 1)).rejects.toEqual(problem('newcomer'))
})
