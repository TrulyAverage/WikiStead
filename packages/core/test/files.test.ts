import { text } from 'node:stream/consumers'
import { schema } from '@wikistead/db'
import { eq } from 'drizzle-orm'
import sharp from 'sharp'
import { afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import type { Actor, Core } from '../src/index.ts'
import { appoint, at, content, createWorld, override, problem, tally, type World } from './setup.ts'

let picture: Buffer
let other: Buffer
let world: World
let files: Core['files']
let ana: Actor
let bea: Actor
let wikiId: string
beforeAll(async () => {
  picture = await sharp({ create: { width: 30, height: 20, channels: 3, background: 'teal' } }).png().toBuffer()
  other = await sharp({ create: { width: 60, height: 20, channels: 3, background: 'red' } }).png().toBuffer()
})
async function setUp(options: Parameters<typeof createWorld>[0] = {}) {
  world = await createWorld(options)
  files = world.core.files
  ana = await world.person('ana')
  wikiId = (await world.core.wikis.create(ana, { name: 'Skerry', address: 'skerry', preset: 'members' })).id
  bea = await appoint(world, wikiId, await world.person('bea'), 'member')
}
beforeEach(() => setUp())
afterEach(() => world.close())

const upload = (name = 'Map of 1987.PNG', more: Partial<Parameters<Core['files']['upload']>[2]> = {}, actor: Actor | null = ana) =>
  files.upload(actor, wikiId, { pageId: null, name, description: 'A map', data: picture, replace: false, ...more })
const page = async (path: string) => (await world.core.pages.create(ana, wikiId, at(path), content('x'))).id
const resolve = async (actor: Actor | null, name = 'map-of-1987.png') => (await files.resolve(actor, wikiId, [name])).get(name) ?? null
const fetch = async (address: string) => {
  const url = new URL(address)
  expect(url.origin).toBe('https://files.wikistead.example')
  return files.open(url.pathname.slice(1), { until: url.searchParams.get('until') ?? undefined, sign: url.searchParams.get('sign') ?? undefined })
}

describe('uploading', () => {
  test('gives an image a clean name and an address', async () => {
    expect(await upload()).toMatchObject({ name: 'map-of-1987.png', description: 'A map', page: null, width: 30, height: 20, uploadedBy: { name: 'ana' } })
    const image = await resolve(null)
    expect(image).toMatchObject({ width: 30, height: 20 })
    expect(new URL(image!.url).search).toBe('')
    expect(await resolve(null, 'Map of 1987.png')).toMatchObject({ url: image!.url })
    const file = await fetch(image!.url)
    expect(file).toMatchObject({ type: 'image/png', public: true })
    expect((await text(file!.stream)).length).toBeGreaterThan(20)
    expect((await upload('photo.gif', { data: other })).name).toBe('photo.png')
  })

  test('needs permission on the page or wiki', async () => {
    const user = await world.person('user1')
    await expect(upload('a.png', {}, null)).rejects.toEqual(problem('signed-out'))
    await expect(upload('a.png', {}, user)).rejects.toEqual(problem('not-allowed'))
    const pageId = await page('tides')
    await override(world, wikiId, { page: pageId }, { upload: 'user' })
    expect(await upload('a.png', { pageId }, user)).toMatchObject({ page: { name: 'tides' } })
  })

  test('to a taken name needs a decision and permission', async () => {
    await upload()
    await expect(upload(undefined, {}, bea)).rejects.toEqual(problem('file-exists', { details: { name: 'map-of-1987.png', mayReplace: false } }))
    await expect(upload(undefined, { replace: true }, bea)).rejects.toEqual(problem('not-allowed'))
    expect(await upload(undefined, { replace: true, data: other })).toMatchObject({ width: 60 })
    expect(await resolve(null)).toMatchObject({ width: 60 })
    await upload('mine.png', {}, bea)
    expect(await upload('mine.png', { replace: true, data: other }, bea)).toMatchObject({ width: 60 })
    expect(await tally(4, () => upload('same.png'))).toEqual({ ok: 1, 'file-exists': 3 })
  })

  test('keeps to the limits, also at the same moment', async () => {
    const { bytes } = await upload('probe.png')
    await world.close()
    await setUp({ uploadLimit: picture.length, wikiStorage: 5 * bytes })
    expect(await tally(10, (index) => upload(`p${index}.png`))).toEqual({ ok: 5, 'storage-full': 5 })
    await expect(upload('big.png', { data: Buffer.concat([picture, Buffer.alloc(1)]) })).rejects.toEqual(problem('file-too-large', { field: 'file' }))
  })

  test('is limited in number', async () => {
    for (let index = 0; index < 20; index++) await upload(`p${index}.png`, {}, bea)
    await expect(upload('p20.png', {}, bea)).rejects.toEqual(problem('too-many-attempts'))
  })
})

describe('versions', () => {
  test('remembers for every version how the image was described and whether it was deleted', async () => {
    const { id } = await upload()
    await upload(undefined, { replace: true, description: 'Another map', data: other })
    await files.delete(ana, id)
    await files.undelete(ana, id)
    const { description, deleted } = schema.fileVersions
    expect(await world.db.select({ description, deleted }).from(schema.fileVersions).orderBy(schema.fileVersions.number)).toEqual([
      { description: 'A map', deleted: false }, { description: 'Another map', deleted: false },
      { description: 'Another map', deleted: true }, { description: 'Another map', deleted: false },
    ])
  })

  test('can be restored, and deleting can be undone', async () => {
    const { id } = await upload()
    await upload(undefined, { replace: true, data: other })
    await expect(files.restore(bea, id, 1)).rejects.toEqual(problem('not-allowed'))
    await files.restore(ana, id, 1)
    expect(await resolve(null)).toMatchObject({ width: 30 })
    expect((await files.versions(null, id)).map(({ number, kind, width }) => [number, kind, width])).toEqual([[3, 'restore', 30], [2, 'replace', 60], [1, 'upload', 30]])

    const { url } = (await resolve(null))!
    await expect(files.delete(bea, id)).rejects.toEqual(problem('not-allowed'))
    await files.delete(ana, id)
    expect(await resolve(null)).toBeNull()
    expect(await fetch(url)).toBeNull()
    expect((await files.list(null, wikiId, {})).files).toEqual([])
    expect((await files.list(ana, wikiId, { deleted: true })).files).toMatchObject([{ id }])
    expect((await files.list(bea, wikiId, { deleted: true })).files).toEqual([])
    const again = await upload()
    await expect(files.undelete(ana, id)).rejects.toEqual(problem('file-exists'))
    await files.delete(ana, again.id)
    await files.undelete(ana, id)
    expect(await resolve(null)).toMatchObject({ width: 30 })
  })

  test('appear in recent changes under the same limits', async () => {
    world.pass({ seconds: 1 })
    const pageId = await page('staff:plans')
    world.pass({ seconds: 1 })
    await upload('secret.png', { pageId })
    world.pass({ seconds: 1 })
    await upload('open.png', {}, bea)
    const names = async (actor: Actor | null, filter = {}) =>
      (await world.core.history.changes(actor, wikiId, filter)).changes.map((change) => change.on === 'file' ? change.file.name : change.page?.name)
    expect(await names(null)).toEqual(expect.arrayContaining(['open.png', 'secret.png', 'plans', 'home', 'guide']))
    expect((await names(null)).slice(0, 3)).toEqual(['open.png', 'secret.png', 'plans'])
    expect(await names(null, { person: 'bea' })).toEqual(['open.png'])
    expect(await names(null, { category: 'staff' })).toEqual(['secret.png', 'plans'])
    await override(world, wikiId, { category: 'staff' }, { view: 'admin' })
    expect(await names(bea)).not.toContain('secret.png')
    expect(await names(ana)).toContain('secret.png')
  })
})

describe('lists', () => {
  test('go on where they ended, even if many deleted images share a name', async () => {
    const [first] = [await upload('a.png')]
    await files.delete(ana, first!.id)
    const [file] = await world.db.select().from(schema.files)
    const [version] = await world.db.select().from(schema.fileVersions)
    for (let i = 0; i < 104; i++) {
      const [copy] = await world.db.insert(schema.files).values({ ...file!, id: undefined, version: 1 }).returning()
      await world.db.insert(schema.fileVersions).values({ ...version!, id: undefined, fileId: copy!.id })
    }
    const seen = new Set<string>()
    for (let after: string | undefined; ;) {
      const part = await files.list(ana, wikiId, { deleted: true, after })
      for (const { id } of part.files) seen.add(id)
      if (!part.next) break
      after = part.next
    }
    expect(seen.size).toBe(105)
  })
})

describe('view limits', () => {
  test('hide the images of a deleted page', async () => {
    const pageId = await page('staff:plans')
    const { id } = await upload('plan.png', { pageId }, bea)
    const plain = (await resolve(null, 'plan.png'))!.url
    await world.core.pages.delete(ana, pageId, 'Spam')
    expect(await fetch(plain)).toBeNull()
    for (const actor of [null, bea]) {
      expect(await resolve(actor, 'plan.png')).toBeNull()
      expect((await files.list(actor, wikiId, {})).files).toEqual([])
      await expect(files.versions(actor, id)).rejects.toEqual(problem('no-file'))
      await expect(files.find(actor, wikiId, 'plan.png')).rejects.toEqual(problem('no-file'))
      expect((await world.core.history.changes(actor, wikiId, {})).changes.filter(({ on }) => on === 'file')).toEqual([])
    }
    expect(await fetch((await resolve(ana, 'plan.png'))!.url)).toMatchObject({ public: false })
    expect((await files.list(ana, wikiId, {})).files).toMatchObject([{ id }])
    await world.core.pages.undelete(ana, pageId)
    expect(await fetch(plain)).toMatchObject({ public: true })
  })

  test('follow the page an image was uploaded for', async () => {
    const pageId = await page('staff:plans')
    const { id } = await upload('plan.png', { pageId })
    const plain = (await resolve(null, 'plan.png'))!.url
    await override(world, wikiId, { category: 'staff' }, { view: 'admin' })

    expect(await fetch(plain)).toBeNull()
    for (const actor of [null, bea]) {
      expect(await resolve(actor, 'plan.png')).toBeNull()
      expect((await files.list(actor, wikiId, {})).files).toEqual([])
      await expect(files.versions(actor, id)).rejects.toEqual(problem('no-file'))
      await expect(files.find(actor, wikiId, 'plan.png')).rejects.toEqual(problem('no-file'))
    }
    const error = await upload('plan.png', {}, bea).catch((error) => error)
    expect(error).toEqual(problem('file-exists', { details: { name: 'plan.png', mayReplace: false } }))

    const signed = (await resolve(ana, 'plan.png'))!.url
    expect(await fetch(signed)).toMatchObject({ public: false })
    expect((await resolve(ana, 'plan.png'))!.url).toBe(signed)
    expect(await fetch(signed.replace(/sign=./, (part) => `sign=${part.endsWith('A') ? 'B' : 'A'}`))).toBeNull()
    expect(await fetch(signed.replace(/until=\d/, 'until=9'))).toBeNull()
    expect(await fetch(signed.replace(/&?sign=[^&]*/, ''))).toBeNull()
    world.pass({ minutes: 9 })
    expect(await fetch(signed)).not.toBeNull()
    world.pass({ minutes: 12 })
    expect(await fetch(signed)).toBeNull()
  })

  test('of a private wiki cover images without a page', async () => {
    await upload()
    await world.db.update(schema.wikis).set({ permissions: { view: 'member', create: 'member', edit: 'member', rename: 'member', delete: 'member', upload: 'member', moderate: 'moderator', manage: 'admin' } }).where(eq(schema.wikis.id, wikiId))
    expect(await resolve(null)).toBeNull()
    expect((await fetch((await resolve(bea))!.url))?.public).toBe(false)
  })

  test('paths that nobody made lead nowhere', async () => {
    for (const path of ['', 'x', '../../etc/passwd', '00000000-0000-4000-8000-000000000000/a.png', '%00']) expect(await files.open(path, {})).toBeNull()
  })
})

describe('stored files', () => {
  test('disappear with their page, and after failed uploads', async () => {
    const pageId = await page('tides')
    await upload('a.png', { pageId })
    await upload('b.png')
    expect(await world.storedFiles()).toBe(2)
    await Promise.allSettled([upload('b.png'), upload('b.png')])
    await world.core.pages.delete(ana, pageId, '')
    await world.core.cleanUp()
    expect(await world.storedFiles()).toBe(2)
    await world.core.pages.removeForever(ana, pageId)
    world.pass({ hours: 2 })
    await world.core.cleanUp()
    expect(await world.storedFiles()).toBe(1)
    expect(await resolve(null, 'a.png')).toBeNull()
  })
})
