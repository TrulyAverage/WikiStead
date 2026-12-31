import { schema } from '@wikistead/db'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { Actor, Core, Role } from '../src/index.ts'
import { appoint, at, content, createWorld, override, problem, tally, type World } from './setup.ts'

let world: World
let pages: Core['pages']
let ana: Actor
let bea: Actor
let tom: Actor
let wikiId: string
beforeEach(async () => {
  world = await createWorld()
  pages = world.core.pages
  ana = await world.person('ana')
  wikiId = (await world.core.wikis.create(ana, { name: 'Skerry', address: 'skerry', preset: 'members' })).id
  bea = await appoint(world, wikiId, await world.person('bea'), 'member')
  tom = await appoint(world, wikiId, await world.person('tom'), 'trusted')
})
afterEach(() => world.close())

const create = async (path: string, actor = ana) => (await pages.create(actor, wikiId, at(path), content('Water'))).id
const find = (path: string, actor: Actor | null = ana) => pages.find(actor, wikiId, at(path))
const rename = (actor: Actor, id: string, to: string, keepRedirect = true) => pages.rename(actor, id, { to: at(to), keepRedirect, summary: '' })
const log = async () => (await world.db.select().from(schema.moderationLog)).map(({ action, details }) => ({ action, ...details }))

describe('renaming', () => {
  test('leaves old addresses that lead to the page', async () => {
    const id = await create('tides')
    await rename(tom, id, 'sea')
    await rename(tom, id, 'guide:sea')
    await rename(tom, id, 'ocean')
    for (const path of ['tides', 'sea', 'guide:sea']) expect(await find(path, null)).toEqual({ kind: 'redirect', to: at('ocean') })
    expect(await pages.oldAddresses(tom, id)).toEqual([at('sea'), at('tides'), at('guide:sea')])
    expect(await find('ocean')).toMatchObject({ page: { id, revision: 4 } })
    expect((await world.core.history.list(null, id)).revisions.map(({ kind, address }) => [kind, address!.name])).toEqual([
      ['rename', 'ocean'], ['rename', 'sea'], ['rename', 'sea'], ['create', 'tides'],
    ])
    expect(await pages.existing(null, wikiId, [at('tides'), at('ocean')])).toEqual(new Set(['tides', 'ocean']))
  })

  test('into a category that other people may read has to be confirmed', async () => {
    await override(world, wikiId, { category: 'staff' }, { view: 'admin' })
    const id = await create('staff:plans')
    const move = (to: string, viewers?: Role) => pages.rename(ana, id, { to: at(to), keepRedirect: false, summary: '', viewers })
    const refused = { code: 'viewers-change', details: { before: 'admin', after: 'visitor' } }
    await expect(move('plans')).rejects.toMatchObject(refused)
    await expect(move('plans', 'member')).rejects.toMatchObject(refused)
    expect(await find('staff:plans')).toMatchObject({ page: { id } })
    await move('plans', 'visitor')
    expect(await find('plans', null)).toMatchObject({ page: { id } })

    await pages.delete(ana, id, '')
    await expect(pages.undelete(ana, id, at('staff:plans'))).rejects.toMatchObject({ code: 'viewers-change' })
    await pages.undelete(ana, id, at('staff:plans'), 'admin')

    // Rules of its own stay with the page.
    await override(world, wikiId, { page: id }, { view: 'admin' })
    await move('plans')
    expect(await find('plans', bea)).toMatchObject({ kind: 'missing' })
  })

  test('back to an old address removes that one', async () => {
    const id = await create('tides')
    await rename(tom, id, 'sea')
    await rename(tom, id, 'tides')
    expect(await find('tides')).toMatchObject({ kind: 'page' })
    expect(await pages.oldAddresses(tom, id)).toEqual([at('sea')])
  })

  test('without a redirect frees the address', async () => {
    const id = await create('tides')
    await rename(tom, id, 'sea', false)
    expect(await find('tides')).toMatchObject({ kind: 'missing' })
  })

  test('to the same address changes nothing', async () => {
    const id = await create('tides')
    await rename(tom, id, 'Tides')
    expect(await find('tides')).toMatchObject({ page: { revision: 1 } })
  })

  test('needs permission here and in the new category', async () => {
    const id = await create('tides')
    await expect(rename(bea, id, 'sea')).rejects.toEqual(problem('not-allowed'))
    await override(world, wikiId, { category: 'staff' }, { create: 'admin' })
    await expect(rename(tom, id, 'staff:sea')).rejects.toEqual(problem('not-allowed'))
    for (const name of ['home']) {
      const found = await find(name)
      await expect(rename(ana, found.kind === 'page' ? found.page.id : '', 'x')).rejects.toEqual(problem('not-allowed'))
    }
  })

  test('to a taken address is refused, also at the same moment', async () => {
    const ids = await Promise.all(['one', 'two', 'three'].map((path) => create(path)))
    await create('sea')
    await expect(rename(tom, ids[0]!, 'sea')).rejects.toEqual(problem('page-exists', { details: { visible: true } }))
    expect(await tally(3, (index) => rename(tom, ids[index]!, 'ocean'))).toEqual({ ok: 1, 'page-exists': 2 })
  })

  test('keeps old addresses from new pages until they are removed', async () => {
    const id = await create('tides')
    await rename(tom, id, 'sea')
    await expect(create('tides')).rejects.toEqual(problem('old-address', { details: { page: 'sea' } }))
    await expect(rename(tom, await create('other'), 'tides')).rejects.toEqual(problem('old-address'))
    await override(world, wikiId, { page: id }, { view: 'admin' })
    await expect(create('tides', bea)).rejects.toEqual(problem('old-address', { details: { page: null } }))
    await expect(pages.removeOldAddress(bea, id, at('tides'))).rejects.toEqual(problem('no-page'))
    await pages.removeOldAddress(ana, id, at('tides'))
    await expect(create('tides', bea)).resolves.toBeTruthy()
  })

  test('into a hidden category hides history and old address', async () => {
    const id = await create('tides')
    await override(world, wikiId, { category: 'staff' }, { view: 'moderator' })
    await pages.rename(ana, id, { to: at('staff:tides'), keepRedirect: true, summary: '', viewers: 'moderator' })
    expect(await find('tides', bea)).toEqual({ kind: 'missing', mayCreate: true })
    expect(await pages.existing(bea, wikiId, [at('tides')])).toEqual(new Set())
    await expect(world.core.history.list(bea, id)).rejects.toEqual(problem('no-page'))
    expect(JSON.stringify(await world.core.history.changes(bea, wikiId, {}))).not.toContain('tides')
  })
})

describe('deleting', () => {
  test('is remembered in every revision', async () => {
    const { id } = await world.core.pages.create(ana, wikiId, at('sunk'), content('x'))
    await world.core.pages.delete(ana, id, '')
    await world.core.pages.undelete(ana, id)
    const { deleted, pageId, number } = schema.revisions
    expect(await world.db.select({ deleted }).from(schema.revisions).where(eq(pageId, id)).orderBy(number)).toEqual([{ deleted: false }, { deleted: true }, { deleted: false }])
  })

  test('can be undone', async () => {
    const id = await create('tides')
    await expect(pages.delete(tom, id, '')).rejects.toEqual(problem('not-allowed'))
    await pages.delete(ana, id, 'Not needed')
    expect(await find('tides')).toMatchObject({ kind: 'missing' })
    for (const actor of [bea, null]) expect(await pages.deleted(actor, wikiId)).toEqual([])
    expect(await pages.deleted(ana, wikiId)).toMatchObject([{ id, name: 'tides', title: 'Tides' }])
    await expect(pages.save(ana, id, { ...content('x'), base: 2 })).rejects.toEqual(problem('no-page'))
    await pages.undelete(ana, id)
    expect(await find('tides', null)).toMatchObject({ page: { id, revision: 3 } })
    expect(await pages.deleted(ana, wikiId)).toEqual([])
  })

  test('frees the address, and undoing asks for another one', async () => {
    const id = await create('tides')
    await pages.delete(ana, id, '')
    await create('tides')
    await expect(pages.undelete(ana, id)).rejects.toEqual(problem('page-exists'))
    await pages.undelete(ana, id, at('old-tides'))
    expect(await find('old-tides')).toMatchObject({ page: { id } })
  })

  test('the home page is refused', async () => {
    const home = await find('home')
    await expect(pages.delete(ana, home.kind === 'page' ? home.page.id : '', '')).rejects.toEqual(problem('not-allowed'))
  })

  test('an old address of a deleted page can be used again', async () => {
    const id = await create('tides')
    await rename(tom, id, 'sea')
    await pages.delete(ana, id, '')
    expect(await find('tides')).toMatchObject({ kind: 'missing', mayCreate: true })
    const next = await create('tides')
    await pages.undelete(ana, id)
    expect(await find('tides')).toMatchObject({ page: { id: next } })
  })

  test('forever is for owners and leaves a note in the log', async () => {
    const adam = await appoint(world, wikiId, await world.person('adam'), 'admin')
    const id = await create('tides')
    await expect(pages.removeForever(ana, id)).rejects.toEqual(problem('not-deleted'))
    await pages.delete(adam, id, '')
    await expect(pages.removeForever(adam, id)).rejects.toEqual(problem('not-allowed'))
    await pages.removeForever(ana, id)
    for (const table of [schema.revisions, schema.pageContents]) expect(await world.db.select().from(table).where(eq(table.pageId, id))).toEqual([])
    expect(await log()).toContainEqual({ action: 'remove-page', page: 'tides', title: 'Tides', revisions: 2 })
  })
})

describe('permissions of pages and categories', () => {
  test('take effect at once and are logged', async () => {
    const id = await create('staff:plans')
    await expect(pages.setAccess(tom, id, {}, { view: 'member' })).rejects.toEqual(problem('not-allowed'))
    await pages.setAccess(ana, id, {}, { view: 'member' })
    expect(await find('staff:plans', null)).toMatchObject({ kind: 'missing' })
    await pages.setCategoryAccess(ana, wikiId, 'staff', {}, { view: 'admin', edit: 'admin' })
    expect(await find('staff:plans', bea)).toMatchObject({ kind: 'page', page: { can: { edit: false } } })
    await pages.setAccess(ana, id, { view: 'member' }, {})
    expect(await find('staff:plans', bea)).toMatchObject({ kind: 'missing' })
    expect(await pages.access(ana, id)).toMatchObject({ page: {}, category: { view: 'admin', edit: 'admin' }, wiki: { view: 'visitor' } })
    expect(await log()).toEqual([
      { action: 'page-access', page: 'staff:plans', pageId: id, before: {}, after: { view: 'member' } },
      { action: 'category-access', category: 'staff', before: {}, after: { view: 'admin', edit: 'admin' } },
      { action: 'page-access', page: 'staff:plans', pageId: id, before: { view: 'member' }, after: {} },
    ])
  })

  test('never overwrite a change made meanwhile', async () => {
    const id = await create('plans')
    await pages.setAccess(ana, id, {}, { view: 'member' })
    await expect(pages.setAccess(ana, id, {}, { view: 'admin' })).rejects.toEqual(problem('settings-changed', { details: { current: { view: 'member' } } }))
    expect(await tally(4, () => pages.setCategoryAccess(ana, wikiId, 'staff', {}, { view: 'admin' }))).toEqual({ ok: 1, 'settings-changed': 3 })
  })

  test('cannot shut out the person who sets them', async () => {
    const adam = await appoint(world, wikiId, await world.person('adam'), 'admin')
    const id = await create('plans')
    await expect(pages.setAccess(adam, id, {}, { view: 'owner' })).rejects.toEqual(problem('invalid', { field: 'view' }))
    await expect(pages.setCategoryAccess(adam, wikiId, 'staff', {}, { edit: 'owner' })).rejects.toEqual(problem('invalid', { field: 'edit' }))
    await pages.setAccess(ana, id, {}, { edit: 'owner' })
    // What an owner demanded stays, but an admin may not set it.
    await expect(pages.setAccess(adam, id, { edit: 'owner' }, { edit: 'owner', view: 'member' })).resolves.toBeUndefined()
    await expect(pages.setAccess(ana, id, { edit: 'owner', view: 'member' }, { edit: 'visitor' })).rejects.toEqual(problem('invalid'))
    await expect(pages.setAccess(ana, id, { edit: 'owner', view: 'member' }, { manage: 'admin' })).rejects.toEqual(problem('invalid'))
  })
})
