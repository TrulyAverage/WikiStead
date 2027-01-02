import { createWriteStream } from 'node:fs'
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buffer } from 'node:stream/consumers'
import { pipeline } from 'node:stream/promises'
import { schema } from '@wikistead/db'
import { and, eq, isNotNull, sql } from 'drizzle-orm'
import sharp from 'sharp'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { ZipFile } from 'yazl'
import { writeArchive } from '../src/archive/write.ts'
import type { Actor, Core, CoreOptions, Role } from '../src/index.ts'
import { runNext } from '../src/transfer-jobs.ts'
import { buildFullWiki } from './full-wiki.ts'
import { appoint, at, cast, content, createWorld, problem, type World } from './setup.ts'
import { json, lines, readZip } from './zip.ts'

const usual = process.env.TMPDIR
let folder: string
/** The wiki from which everything here comes, and its archive. */
let source: World
let original: string
let good: string
let files: Map<string, Buffer>
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'wikistead-restore-test-'))
  // Other tests make temporary folders at the same time.
  process.env.TMPDIR = folder
  good = join(folder, 'good.zip')
  source = await createWorld()
  original = (await buildFullWiki(source)).wikiId
  await writeArchive(source.context, original, good)
  files = await readZip(good)
}, 30_000)
afterAll(async () => {
  await source.close()
  if (usual === undefined) delete process.env.TMPDIR
  else process.env.TMPDIR = usual
  await rm(folder, { recursive: true })
})

let world: World
let core: Core
let rex: Actor
const begin = async (options: Partial<CoreOptions> & { fewWikis?: boolean } = {}) => {
  world = await createWorld(options)
  core = world.core
  world.pass({ hours: 1 })
  rex = await world.person('rex')
}
beforeEach(() => begin())
afterEach(() => world.close())

const { accounts, moderationLog, pages, revisions, transfers, wikis } = schema
let count = 0
/** A copy of an archive, because what is uploaded does not stay where it was. */
const copyOf = async (path: string) => { const copy = join(folder, `copy-${++count}.zip`); await copyFile(path, copy); return copy }
async function pack(changes: (parts: Map<string, Buffer>) => void): Promise<string> {
  const parts = new Map(files)
  changes(parts)
  const path = join(folder, `packed-${++count}.zip`)
  const zip = new ZipFile()
  for (const [name, data] of parts) zip.addBuffer(data, name)
  zip.end()
  await pipeline(zip.outputStream, createWriteStream(path))
  return path
}
const start = async (path = good, input: { name?: string; address?: string } = {}, actor = rex) => core.transfers.restore(actor, { name: '', address: 'haven', ...input, archive: await copyOf(path) })
/** Restores an archive to the end and returns the wiki. */
async function restore(path = good, input: { name?: string; address?: string } = {}): Promise<string> {
  const { id } = await start(path, input)
  const result = await runNext(world.context)
  if (result?.status !== 'ready') throw new Error(JSON.stringify((await core.transfers.find(rex, id)).problem))
  return (await core.wikis.find(input.address ?? 'haven'))!.id
}
const rowsOf = async (table: string) => Number((await world.db.execute<{ count: string }>(sql.raw(`select count(*) from ${table}`)))[0]!.count)
const TABLES = ['wikis', 'pages', 'page_contents', 'revisions', 'page_words', 'files', 'file_versions', 'categories', 'redirects', 'members', 'themes', 'theme_versions', 'elements', 'element_names', 'element_versions']
const nothingLeft = async () => {
  for (const table of TABLES) expect(await rowsOf(table), table).toBe(0)
  expect(await world.db.$count(accounts, isNotNull(accounts.importedInto))).toBe(0)
  world.pass({ days: 2 })
  await core.cleanUp()
  expect(await world.storedFiles()).toBe(0)
  expect((await readdir(tmpdir())).filter((name) => name.startsWith('wikistead-transfer-'))).toEqual([])
}

describe('a restored wiki', () => {
  test('has everything the original had', async () => {
    const wikiId = await restore()
    const again = join(folder, 'again.zip')
    await writeArchive(world.context, wikiId, again)
    const second = await readZip(again)
    expect(json(second, 'wiki.json')).toEqual({ ...json(files, 'wiki.json'), from: 'https://haven.wikistead.example/', exportedAt: world.context.now().toISOString() })
    const people = json(files, 'people.json')
    // Only people with a role and no work come after rex, who is in the log.
    const silent = people.pop()
    expect(json(second, 'people.json')).toEqual([...people, { person: people.length + 1, name: 'rex', role: 'owner' }, { ...silent, person: people.length + 2 }])
    for (const name of ['themes.jsonl', 'theme-css.jsonl', 'elements.jsonl', 'element-versions.jsonl', 'pages.jsonl', 'history.jsonl', 'images.jsonl']) expect(lines(second, name), name).toEqual(lines(files, name))
    const log = lines(second, 'log.jsonl')
    expect(log.slice(0, -1)).toEqual(lines(files, 'log.jsonl'))
    expect(log.at(-1)).toEqual({ at: world.context.now().toISOString(), action: 'restored', by: people.length + 1, target: null, page: null, details: { from: 'https://skerry.wikistead.example/', exported: json(files, 'wiki.json').exportedAt } })
    const others = [...files].filter(([name]) => name.startsWith('image') || name.startsWith('pages/')).filter(([name]) => !name.endsWith('.jsonl'))
    expect([...second.keys()].sort()).toEqual([...files.keys()].sort())
    for (const [name, data] of others) expect(second.get(name)!.equals(data), name).toBe(true)
  })

  test('has the usual look and menu if the archive is from before there were themes', async () => {
    const old = fileURLToPath(new URL('./archives/version-1.zip', import.meta.url))
    const before = await readZip(old)
    // The clock of this computer can be behind the one that wrote it.
    world.pass({ seconds: Math.max(0, (Date.parse(json(before, 'wiki.json').exportedAt) - world.context.now().getTime()) / 1000) })
    const wikiId = await restore(old)
    const { themes, categories } = await core.themes.list(rex, wikiId)
    expect(themes).toMatchObject([{ name: 'Standard', values: {}, usedBy: { wiki: true, categories: [], pages: 0 } }])
    expect(categories.every(({ theme }) => theme === null)).toBe(true)
    expect((await core.menu.read(rex, wikiId)).usual).toBe(true)
    const again = join(folder, 'from-old.zip')
    await writeArchive(world.context, wikiId, again)
    const after = await readZip(again)
    expect(json(after, 'wiki.json')).toMatchObject({ format: 4, theme: 1, categoryThemes: {}, menu: null, categories: json(before, 'wiki.json').categories })
    for (const name of ['pages.jsonl', 'images.jsonl']) expect(lines(after, name), name).toEqual(lines(before, name))
    expect(lines(after, 'history.jsonl').map(({ content, ...rest }) => ({ ...rest, content: 'sameAs' in content ? content : { ...content, theme: undefined } }))).toEqual(lines(before, 'history.jsonl').map((line) => expect.objectContaining(line)))
  })

  test('has its themes without CSS if the archive is from before there was any', async () => {
    const old = await pack((parts) => {
      parts.delete('theme-css.jsonl')
      parts.set('wiki.json', Buffer.from(JSON.stringify({ ...json(files, 'wiki.json'), format: 2 })))
    })
    const { themes } = await core.themes.list(rex, await restore(old))
    expect(themes.map(({ name, css }) => [name, css])).toEqual([['Standard', false], ['Night 🌙', false], ['Harbour', false], ['Clear', false]])
  })

  test('has no elements of its own if the archive is from before there were any, and its pages keep what was in them', async () => {
    const old = await pack((parts) => {
      for (const name of ['elements.jsonl', 'element-versions.jsonl']) parts.delete(name)
      parts.set('wiki.json', Buffer.from(JSON.stringify({ ...json(files, 'wiki.json'), format: 3 })))
    })
    const wikiId = await restore(old)
    expect((await core.elements.list(rex, wikiId)).elements).toEqual([])
    expect(lines(files, 'history.jsonl')).toHaveLength(await world.db.$count(revisions))
  })

  test('has elements that pages show, and that people can change', async () => {
    const wikiId = await restore()
    const { elements } = await core.elements.list(rex, wikiId)
    expect(elements.map(({ name, pages, deleted }) => [name, pages, deleted !== null])).toEqual([['character-card', 1, false], ['notice', 1, false], ['short-lived', 1, true]])
    expect((await core.elements.named(wikiId, ['card']))('card')).toMatchObject({ name: 'character-card', content: true, css: true, formerNames: ['card', 'character'] })
    const { element } = await core.elements.edit(rex, wikiId, 'character-card')
    expect(element).toMatchObject({ number: 2, css: '.ws-box { color: "Ä⚓" }\n' })
    expect((await core.elements.publish(rex, wikiId, 'character-card', { ...element, css: '', base: element.versionId, note: '' })).number).toBe(3)
    await core.elements.restore(rex, wikiId, 'short-lived')
    await expect(core.elements.add(rex, wikiId, { from: 'empty', label: 'Card', name: 'card' })).rejects.toEqual(problem('invalid', { field: 'name' }))
  })

  test('has the theme of a category whose name means something in JavaScript', async () => {
    const path = await pack((parts) => parts.set('wiki.json', Buffer.from(JSON.stringify({ ...json(files, 'wiki.json'), categoryThemes: { constructor: 3 } }))))
    const wikiId = await restore(path)
    const [row] = await world.db.select().from(schema.categories).where(eq(schema.categories.name, 'constructor'))
    expect(row).toMatchObject({ overrides: {}, themeId: (await core.themes.list(rex, wikiId)).themes[2]!.id })
  })

  test('belongs only to the person who restored it', async () => {
    // Someone here has the name of someone there.
    const ana = await world.person('ana')
    const wikiId = await restore(good, { name: 'Haven' })
    expect((await core.members.list(rex, wikiId, {})).members).toMatchObject([{ username: 'rex', role: 'owner' }])
    expect(await core.wikis.open(rex, wikiId)).toMatchObject({ name: 'Haven', address: 'haven', role: 'owner', status: 'active' })
    expect(await core.wikis.open(ana, wikiId)).toMatchObject({ role: 'user', member: false })
    expect(await core.wikis.mine(ana)).toEqual([])
    await expect(core.people.find(rex, wikiId, 'ana')).rejects.toEqual(problem('no-person'))
    expect((await core.history.changes(rex, wikiId, { person: 'ana' })).changes).toEqual([])
  })

  test('shows each role the same as the original', async () => {
    const wikiId = await restore()
    const [before, after] = [await cast(source, original), await cast(world, wikiId)]
    const look = async (core: Core, actor: Actor | null, wikiId: string) => {
      const all = async <Item>(read: (after?: string) => Promise<{ items: Item[]; next: string | null }>) => {
        const items: Item[] = []
        let next: string | null | undefined
        do {
          const part = await read(next ?? undefined)
          items.push(...part.items)
          next = part.next
        } while (next)
        return items
      }
      const settle = (work: Promise<unknown>) => work.catch((error) => error.code)
      const pages = await all(async (after) => { const { pages, next } = await core.pages.list(actor, wikiId, { after }); return { items: pages.map(({ category, name, title }) => [category, name, title]), next } })
      const { look, menu } = await core.wikis.open(actor, wikiId)
      return {
        pages, menu, look: [look.name, look.paper],
        crossing: await settle(core.pages.find(actor, wikiId, at('tale:crossing')).then((found) => (found.kind === 'page' ? found.page.look.name : found.kind))),
        deleted: (await core.pages.deleted(actor, wikiId)).map(({ category, name }) => [category, name]),
        files: (await all(async (after) => { const { files, next } = await core.files.list(actor, wikiId, { after }); return { items: files, next } })).map(({ name, description, width, bytes, pageUrl, url, can }) => [name, description, width, bytes, pageUrl === url, url.includes('sign='), can]),
        changes: (await all(async (before) => { const { changes, next } = await core.history.changes(actor, wikiId, { before }); return { items: changes, next } })).map((change) => JSON.stringify([change.kind, 'page' in change ? change.page && [change.page.category, change.page.name] : null, change.at, 'number' in change ? change.number : null])).sort(),
        found: await Promise.all(['tour', 'moderators', 'SECRET', '満潮', 'again'].map(async (text) => (await core.search.find(actor, wikiId, { text, ip: '10.3.3.3' })).results.map(({ page, excerpt }) => [page.category, page.name, excerpt]).sort())),
        staff: await settle(core.pages.find(actor, wikiId, at('staff:plans')).then((found) => found.kind)),
        plan: await settle(core.files.find(actor, wikiId, 'plan.png').then(() => 'ok')),
        oldName: await settle(core.pages.find(actor, wikiId, at('old-name')).then((found) => found.kind)),
      }
    }
    for (const role of Object.keys(before) as Role[]) expect(await look(core, after[role], wikiId), role).toEqual(await look(source.core, before[role], original))
  }, 20_000)

  test('waits for an operator where new wikis have to', async () => {
    await world.close()
    await begin({ approveWikis: true })
    const wikiId = await restore()
    expect((await core.wikis.find('haven'))!.status).toBe('pending')
    expect(wikiId).toBeTruthy()
  })

  test('has images that can be seen, in a smaller copy if they are large', async () => {
    const wikiId = await restore()
    const wreck = await core.files.find(rex, wikiId, 'wreck.jpg')
    for (const [address, width] of [[wreck.url, 2000], [wreck.pageUrl, 1600]] as const) {
      const { stream } = (await core.files.open(new URL(address).pathname.slice(1), {}))!
      expect((await sharp(await buffer(stream)).metadata()).width).toBe(width)
    }
    expect(await world.db.select().from(schema.fileRemovals).where(sql`path not like 'archives/%'`)).toEqual([])
  })
})

test('an image that got larger when it was uploaded can be restored', async () => {
  const from = await createWorld({ uploadLimit: 1_000_000 })
  try {
    const noise = Buffer.from(Array.from({ length: 1700 * 1700 * 3 }, (_, index) => (index * 2654435761) >>> 24))
    const photo = await sharp(noise, { raw: { width: 1700, height: 1700, channels: 3 } }).jpeg({ quality: 50 }).toBuffer()
    const ana = await from.person('ana')
    const wiki = await from.core.wikis.create(ana, { address: 'photos', name: 'Photos', preset: 'open' })
    await from.core.files.upload(ana, wiki.id, { pageId: null, name: 'noise.jpg', description: '', data: photo, replace: false })
    const archive = join(folder, 'photos.zip')
    await writeArchive(from.context, wiki.id, archive)
    expect(photo.length).toBeLessThan(1_000_000)
    expect((await readZip(archive)).get('images/noise.jpg')!.length).toBeGreaterThan(1_000_000)
    await world.close()
    await begin({ uploadLimit: 1_000_000 })
    await restore(archive)
  } finally {
    await from.close()
  }
})

describe('people of the original', () => {
  const author = async (wikiId: string) => (await core.history.list(rex, (await core.pages.find(rex, wikiId, at('guide:newer-name')) as any).page.id)).revisions[0]!.author

  test('are named, and told apart from people here', async () => {
    const wikiId = await restore()
    const zed = (await core.history.changes(rex, wikiId, {})).changes.find(({ author }) => author.name === 'zed')!.author
    expect(zed).toEqual({ name: 'zed', username: expect.stringMatching(/^imported-[0-9a-f]{16}$/), deleted: false, imported: true })
    expect(await core.people.find(rex, wikiId, zed.username)).toMatchObject({ person: zed, role: null, mayForget: true })
    // Gina had deleted her account there.
    const gina = (await core.history.changes(rex, wikiId, {})).changes.find(({ author }) => author.name === 'Former author')!.author
    expect(gina).toMatchObject({ deleted: true, imported: true })
  })

  test('are not affected by what happens to someone with their name', async () => {
    const wikiId = await restore()
    const zed = await appoint(world, wikiId, await world.person('zed'), 'trusted')
    world.pass({ seconds: 1 })
    await core.pages.create(zed, wikiId, at('by-zed'), content('x'))
    const before = (await core.pages.list(rex, wikiId, {})).pages.length
    world.pass({ seconds: 1 })
    await core.reverts.revert(rex, wikiId, zed.accountId, { since: null, until: null })
    expect((await core.pages.list(rex, wikiId, {})).pages).toHaveLength(before - 1)
    expect((await core.people.find(rex, wikiId, 'zed')).person).toEqual({ name: 'zed', username: 'zed', deleted: false, imported: false })
  })

  test('can be forgotten by owners and operators', async () => {
    const wikiId = await restore()
    const person = await author(wikiId)
    const [{ id } = { id: '' }] = await world.db.select({ id: accounts.id }).from(accounts).where(eq(accounts.username, person.username))
    const people = await cast(world, wikiId)
    for (const role of ['visitor', 'user', 'member', 'trusted', 'moderator', 'admin'] as const) {
      await expect(core.people.forget(people[role], wikiId, id), role).rejects.toEqual(problem(role === 'visitor' ? 'signed-out' : 'not-allowed'))
      expect(await core.people.find(people[role], wikiId, person.username)).toMatchObject({ mayForget: false })
    }
    await expect(core.people.forget(rex, wikiId, people.member!.accountId)).rejects.toEqual(problem('no-person'))
    await expect(core.people.forget(rex, wikiId, 'x')).rejects.toEqual(problem('no-person'))
    world.pass({ seconds: 1 })
    await core.people.forget(rex, wikiId, id)
    expect(await author(wikiId)).toEqual({ ...person, name: 'Former author', deleted: true })
    const { entries } = await core.log.list(rex, wikiId, {})
    expect(entries[0]).toMatchObject({ action: 'author-forgotten', actor: { name: 'rex' }, target: { name: 'Former author' } })
    expect(JSON.stringify(await world.db.select().from(moderationLog).where(eq(moderationLog.action, 'author-forgotten')))).not.toContain(person.name)
    const again = join(folder, `forgotten-${++count}.zip`)
    await writeArchive(world.context, wikiId, again)
    for (const [name, data] of await readZip(again)) if (/\.(jsonl?|md|txt)$/.test(name)) expect(data.toString(), name).not.toContain(person.name)
    // Once is enough.
    await core.people.forget(rex, wikiId, id)
    expect((await core.log.list(rex, wikiId, {})).entries.filter(({ action }) => action === 'author-forgotten')).toHaveLength(1)
    const [other] = await world.db.select({ id: accounts.id }).from(accounts).where(and(isNotNull(accounts.importedInto), eq(accounts.importedName, 'zed')))
    await core.people.forget({ ...people.user!, operator: true }, wikiId, other!.id)
    expect((await core.log.list(rex, wikiId, {})).entries.find(({ actor }) => actor === 'operator')).toMatchObject({ action: 'author-forgotten' })
  })

  test('are listed with their roles until an owner has seen them', async () => {
    const wikiId = await restore()
    expect(await core.people.former(rex, wikiId)).toEqual([
      { name: 'ana', role: 'owner' }, { name: 'Élodie', role: 'admin' }, { name: 'helper', role: 'admin' }, { name: 'mod', role: 'moderator' }, { name: 'zed', role: 'trusted' },
    ])
    const admin = await appoint(world, wikiId, await world.person('admin1'), 'admin')
    await expect(core.people.former(admin, wikiId)).rejects.toEqual(problem('not-allowed'))
    await expect(core.people.dismissFormer(admin, wikiId)).rejects.toEqual(problem('not-allowed'))
    await core.people.dismissFormer(rex, wikiId)
    expect(await core.people.former(rex, wikiId)).toEqual([])
  })

  test('appear in the log, which says what came from the archive', async () => {
    const wikiId = await restore()
    const { entries } = await core.log.list(rex, wikiId, {})
    expect(entries[0]).toMatchObject({ action: 'restored', imported: false, actor: { name: 'rex', imported: false } })
    expect(entries.slice(1).every(({ imported }) => imported)).toBe(true)
    expect(entries.every(({ details }) => !('imported' in details) && !('operator' in details))).toBe(true)
    expect(entries.find(({ action }) => action === 'role')).toMatchObject({ actor: { name: 'ana', imported: true }, target: { name: 'zed' } })
    expect(entries.find(({ action }) => action === 'wiki-suspended')).toMatchObject({ actor: 'operator' })
    expect(entries.find(({ action }) => action === 'hide-revision')).toMatchObject({ page: 'open' })
    const mod = await appoint(world, wikiId, await world.person('mod'), 'moderator')
    const seen = (await core.log.list(mod, wikiId, {})).entries
    expect(seen.find(({ action, page }) => action === 'page-access' && page === null)).toMatchObject({ hidden: true, details: {} })
  })
})

describe('starting a restore', () => {
  test('is checked like creating a wiki, before and after the upload', async () => {
    await core.wikis.create(rex, { name: 'X', address: 'taken', preset: 'open' })
    const unconfirmed = await world.person('uma', { confirmed: false })
    const cases: [Actor | null, { name: string; address: string }, string, object?][] = [
      [null, { name: '', address: 'haven' }, 'signed-out'], [unconfirmed, { name: '', address: 'haven' }, 'unverified'], [rex, { name: 'x'.repeat(81), address: 'haven' }, 'invalid', { field: 'name' }],
      [rex, { name: '', address: 'no' }, 'invalid', { field: 'address' }], [rex, { name: '', address: 'taken' }, 'address-taken', { field: 'address' }],
    ]
    for (const [actor, input, code, more] of cases) {
      await expect(core.transfers.mayRestore(actor, input)).rejects.toEqual(problem(code, more))
      await expect(core.transfers.restore(actor, { ...input, archive: await copyOf(good) })).rejects.toEqual(problem(code, more))
    }
    await core.transfers.mayRestore(rex, { name: '', address: 'haven' })
    expect(await rowsOf('transfers')).toBe(0)
    expect(await world.storedFiles()).toBe(0)
  })

  test('is refused before the form is read to those who cannot restore anything', async () => {
    await core.transfers.mayUpload(rex)
    await expect(core.transfers.mayUpload(null)).rejects.toEqual(problem('signed-out'))
    await expect(core.transfers.mayUpload(await world.person('new', { confirmed: false }))).rejects.toEqual(problem('unverified'))
    await start()
    await expect(core.transfers.mayUpload(rex)).rejects.toEqual(problem('restore-running'))
  })

  test('counts toward the number of wikis a person can have', async () => {
    await world.close()
    await begin({ wikiLimit: 1 })
    await restore()
    await expect(core.transfers.mayRestore(rex, { name: '', address: 'second' })).rejects.toEqual(problem('wiki-limit'))
    await expect(start(good, { address: 'second' })).rejects.toEqual(problem('wiki-limit'))
  })

  test('counts as a new wiki of a new account, unless it fails', async () => {
    await world.close()
    await begin({ fewWikis: true })
    await start(await pack((parts) => parts.delete('people.json')))
    expect(await runNext(world.context)).toMatchObject({ status: 'failed' })
    await restore()
    await expect(core.transfers.mayRestore(rex, { name: '', address: 'second' })).rejects.toEqual(problem('too-many-attempts'))
    await expect(start(good, { address: 'second' })).rejects.toEqual(problem('too-many-attempts'))
  })

  test('is possible five times a day, and once at a time', async () => {
    const broken = await pack((parts) => parts.delete('people.json'))
    for (let time = 0; time < 5; time++) {
      await start(broken)
      await expect(core.transfers.mayRestore(rex, { name: '', address: 'other' })).rejects.toEqual(problem('restore-running'))
      await expect(start(broken, { address: 'other' })).rejects.toEqual(problem('restore-running'))
      await runNext(world.context)
    }
    await expect(core.transfers.mayRestore(rex, { name: '', address: 'haven' })).rejects.toEqual(problem('too-many-attempts'))
    await expect(start()).rejects.toEqual(problem('too-many-attempts'))
  })

  test('is for an operator on an installation with a single wiki', async () => {
    await world.close()
    await begin({ singleWiki: true })
    await expect(core.transfers.mayRestore(rex, { name: '', address: '' })).rejects.toEqual(problem('not-allowed'))
    const chief = { ...rex, operator: true }
    await start(good, { address: '' }, chief)
    await expect(core.transfers.mayRestore({ ...chief }, { name: '', address: '' })).rejects.toEqual(problem('restore-running'))
    expect(await runNext(world.context)).toMatchObject({ status: 'ready' })
    expect((await core.wikis.only())!.address).toBe('main')
    await expect(core.transfers.mayRestore(chief, { name: '', address: '' })).rejects.toEqual(problem('not-allowed'))
  })

  test('reserves the address, and nobody gets in until the end', async () => {
    const { id } = await start(good, { name: 'Haven' })
    const wiki = (await core.wikis.find('haven'))!
    expect(wiki.status).toBe('restoring')
    await expect(core.wikis.create(await world.person('bea'), { name: 'X', address: 'haven', preset: 'open' })).rejects.toEqual(problem('address-taken'))
    await expect(core.pages.list(rex, wiki.id, {})).rejects.toEqual(problem('wiki-restoring'))
    expect(await core.transfers.find(rex, id)).toMatchObject({ kind: 'restore', status: 'waiting', address: 'haven', name: 'Haven' })
    for (const other of [null, await world.person('joe')]) await expect(core.transfers.find(other, id)).rejects.toEqual(problem(other ? 'no-transfer' : 'signed-out'))
    expect(await core.transfers.restores(rex)).toMatchObject([{ id, status: 'waiting' }])
  })
})

describe('a restore that cannot work', () => {
  const failed = async (path: string) => {
    const { id } = await start(path)
    expect(await runNext(world.context)).toEqual({ id, kind: 'restore', status: 'failed' })
    return (await core.transfers.find(rex, id)).problem!
  }

  test('says what is wrong with the archive and leaves nothing', async () => {
    const broken = await pack((parts) => parts.set('history.jsonl', Buffer.from(parts.get('history.jsonl')!.toString().replace('"kind":"edit"', '"kind":"fly"'))))
    expect(await failed(broken)).toMatchObject({ code: 'archive-invalid', details: { problems: expect.arrayContaining([expect.stringMatching(/^history.jsonl, line \d+, kind: /)]) } })
    await nothingLeft()
    await restore()
  })

  test('names every image that cannot be read', async () => {
    const broken = await pack((parts) => {
      parts.set('images/map.png', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))
      parts.set('images/old-pier.png', parts.get('images/old-pier.png')!.subarray(0, 60))
      parts.set('images/plan.png', parts.get('images/wreck.jpg')!)
    })
    const { code, details } = await failed(broken)
    expect(code).toBe('archive-invalid')
    expect([...details.problems as string[]].sort()).toEqual([expect.stringMatching(/^images\/map.png: This is not an image/), expect.stringMatching(/^images\/old-pier.png: This image is damaged/), 'images/plan.png: The name does not fit this kind of image.'])
    await nothingLeft()
  })

  test('is over if the images with their copies do not fit', async () => {
    const sum = [...files].filter(([name]) => /^image(s|-versions)\//.test(name)).reduce((sum, [, data]) => sum + data.length, 0)
    const { id } = await start()
    expect(await runNext({ ...world.context, wikiStorage: sum + 10 })).toMatchObject({ status: 'failed' })
    expect((await core.transfers.find(rex, id)).problem).toMatchObject({ code: 'archive-too-large' })
    await nothingLeft()
  })

  test.each([['to read the archive', 1_000_000_000], ['for what is in it', 1_000_010_000]])('needs enough space %s', async (_, free) => {
    const { id, bytes } = await start()
    const room = async () => free === 1_000_000_000 ? free : free + bytes!
    expect(await runNext(world.context, { room })).toMatchObject({ status: 'failed' })
    expect((await core.transfers.find(rex, id)).problem).toMatchObject({ code: 'no-room' })
    await nothingLeft()
  })

  test('does not take away a wiki that is open', async () => {
    await restore()
    await expect(start()).rejects.toEqual(problem('address-taken'))
    expect(await core.wikis.find('haven')).toMatchObject({ status: 'active' })
  })
})

test('images lose what does not belong to the picture, and keep the rest as it is', async () => {
  const withPlace = await sharp({ create: { width: 30, height: 20, channels: 3, background: 'navy' } }).withExif({ IFD3: { GPSLatitude: '51/1 30/1 0/1' } }).withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/"><secret/></x:xmpmeta>').png().toBuffer()
  const wikiId = await restore(await pack((parts) => { parts.set('images/map.png', withPlace) }))
  const read = async (name: string) => buffer((await core.files.open(new URL((await core.files.find(rex, wikiId, name)).url).pathname.slice(1), {}))!.stream)
  const { exif, xmp, width } = await sharp(await read('map.png')).metadata()
  expect({ exif, xmp, width }).toEqual({ exif: undefined, xmp: undefined, width: 30 })
  expect((await read('wreck.jpg')).equals(files.get('images/wreck.jpg')!)).toBe(true)
})

describe('a restore that is interrupted', () => {
  /** What a wiki has, without anything that is new each time. */
  const sizes = async () => Object.fromEntries(await Promise.all([...TABLES, 'moderation_log'].map(async (table) => [table, await rowsOf(table)])))

  /** Fails like a worker that disappears, at the step with this number. */
  function breaking(at: number): { context: World['context']; reached: () => boolean } {
    let step = 0
    const next = () => { if (++step === at) throw new Error('Gone') }
    const { db, files } = world.context
    const wrap = <Target extends object>(target: Target, names: string[]): Target => new Proxy(target, { get: (object, key) => {
      const value = Reflect.get(object, key)
      if (typeof value !== 'function') return value
      return names.includes(String(key)) ? async (...rest: unknown[]) => { next(); return value.apply(object, rest) } : value.bind(object)
    } })
    return { context: { ...world.context, db: wrap(db, ['transaction']), files: wrap(files, ['write', 'read']) }, reached: () => step >= at }
  }

  test('begins again from the start, wherever that was', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    await restore()
    const expected = await sizes()
    await core.cleanUp()
    const stored = await world.storedFiles()
    let at = 1
    for (; ; at++) {
      await world.close()
      await begin()
      await start()
      const { context, reached } = breaking(at)
      const result = await runNext(context)
      if (!reached()) break
      expect(result, `step ${at}`).toBeNull()
      expect((await core.wikis.find('haven'))!.status).toBe('restoring')
      world.pass({ minutes: 3 })
      expect(await runNext(world.context), `after step ${at}`).toMatchObject({ status: 'ready' })
      expect(await sizes(), `after step ${at}`).toEqual(expected)
      world.pass({ days: 2 })
      await core.cleanUp()
      expect(await world.storedFiles(), `after step ${at}`).toBe(stored)
    }
    expect(at).toBeGreaterThan(12)
    quiet.mockRestore()
  }, 90_000)

  test('leaves nothing after the third time', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { id } = await start()
    for (let time = 1; time <= 3; time++) {
      await runNext(breaking(6).context)
      world.pass({ minutes: 3 })
    }
    quiet.mockRestore()
    expect(await core.transfers.find(rex, id)).toMatchObject({ status: 'failed', problem: { code: 'transfer-failed' } })
    await nothingLeft()
  })

  test('is not disturbed by the worker it was taken from', async () => {
    await start()
    let go!: () => void
    let arrived!: () => void
    const gate = new Promise<void>((resolve) => { go = resolve })
    const reached = new Promise<void>((resolve) => { arrived = resolve })
    let writes = 0
    const slow = { ...world.context, files: { ...world.context.files, write: async (path: string, data: Buffer) => { if (++writes === 2) { arrived(); await gate } return world.context.files.write(path, data) } } }
    const first = runNext(slow)
    await reached
    world.pass({ minutes: 3 })
    const second = runNext(world.context)
    await new Promise((resolve) => setTimeout(resolve, 100))
    go()
    expect(await second).toMatchObject({ status: 'ready' })
    expect(await first).toBeNull()
    const wikiId = (await core.wikis.find('haven'))!.id
    expect((await world.db.select().from(pages).where(eq(pages.wikiId, wikiId)))).toHaveLength(lines(files, 'pages.jsonl').length)
    expect(await world.db.$count(revisions)).toBe(lines(files, 'history.jsonl').length)
    expect(await world.db.$count(wikis)).toBe(1)
  })

  test('goes on in the thread after the server was stopped', async () => {
    core.startJobs(world.databaseUrl)
    const { id } = await start()
    await vi.waitFor(async () => expect((await world.db.select().from(transfers))[0]!.status).not.toBe('waiting'), { timeout: 15_000, interval: 5 })
    await core.close()
    if ((await world.db.select().from(transfers))[0]!.status !== 'ready') {
      expect((await world.db.select().from(transfers))[0]).toMatchObject({ status: 'waiting', attempts: 0 })
      expect(await runNext(world.context)).toMatchObject({ id, status: 'ready' })
    }
    expect((await core.wikis.find('haven'))!.status).toBe('active')
  })
})

test('the person gets a mail about how it ended', async () => {
  core.startJobs(world.databaseUrl)
  await start(await pack((parts) => parts.delete('log.jsonl')), { address: 'wrong' })
  await vi.waitFor(() => expect(world.mails.some(({ subject }) => subject.includes('could not be restored'))).toBe(true), { timeout: 15_000 })
  expect(world.mails.at(-1)!.text).toMatch(/https:\/\/wikistead.example\/-\/restore\/[0-9a-f-]{36}/)
  await start()
  await vi.waitFor(() => expect(world.mails.at(-1)!.subject).toBe('Skerry ⚓ is restored'), { timeout: 15_000 })
  expect(world.mails.at(-1)!.text).toContain('https://haven.wikistead.example/')
})
