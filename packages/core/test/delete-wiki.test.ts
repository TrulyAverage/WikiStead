import { schema } from '@wikistead/db'
import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, expect, test } from 'vitest'
import type { Actor, Core } from '../src/index.ts'
import { build, type Place } from './calls.ts'
import { appoint, at, content, createWorld, PASSWORD, picture, problem, type World } from './setup.ts'

let world: World
let core: Core
let ana: Actor
let chief: Actor
let place: Place
beforeEach(async () => {
  world = await createWorld()
  core = world.core
  ana = await world.person('ana')
  chief = { ...await world.person('chief'), operator: true }
  place = await build(world, ana)
})
afterEach(() => world.close())

const right = { address: 'skerry', password: PASSWORD }
const count = async (table: string) => Number((await world.db.execute<{ n: string }>(sql`select count(*) as n from ${sql.identifier(table)}`))[0]!.n)
const statusOf = async (wikiId = place.wikiId) => (await world.db.select().from(schema.wikis).where(eq(schema.wikis.id, wikiId)))[0]?.status
const said = async () => (await core.operator.log(chief, {})).entries.map(({ action, details }) => `${action} ${details.wiki}`)

test('asks for the address and the password', async () => {
  await expect(core.wikis.delete(ana, place.wikiId, { ...right, address: 'other' })).rejects.toEqual(problem('invalid', { field: 'address' }))
  await expect(core.wikis.delete(ana, place.wikiId, { ...right, password: 'something else' })).rejects.toEqual(problem('wrong-password', { field: 'current' }))
  expect(await statusOf()).toBe('active')
})

test('can be taken back for 14 days, and nothing is removed until then', async () => {
  const files = await world.storedFiles()
  world.pass({ seconds: 1 })
  await core.wikis.delete(ana, place.wikiId, right)
  await expect(core.wikis.open(null, place.wikiId)).rejects.toEqual(problem('wiki-deleted', { details: {} }))
  const [mine] = await core.wikis.mine(ana)
  expect(mine).toMatchObject({ id: place.wikiId, status: 'deleted', deleted: { until: expect.any(Date), reason: null } })
  await expect(core.wikis.create(chief, { name: 'B', address: 'skerry', preset: 'open' })).rejects.toEqual(problem('address-taken', { field: 'address' }))
  world.pass({ days: 13 })
  await core.cleanUp()
  expect(await world.storedFiles()).toBe(files)
  await core.wikis.keep(ana, place.wikiId)
  expect((await core.pages.find(ana, place.wikiId, at('tides'))).kind).toBe('page')
  world.pass({ days: 5 })
  await core.cleanUp()
  expect(await statusOf()).toBe('active')
  await expect(core.wikis.keep(ana, place.wikiId)).rejects.toEqual(problem('not-deleted'))
  expect(await said()).toEqual(['wiki-kept skerry', 'wiki-deleted skerry'])
  expect((await core.log.list(ana, place.wikiId, {})).entries.slice(0, 2).map(({ action }) => action)).toEqual(['wiki-kept', 'wiki-deleted'])
})

test('is over after 14 days', async () => {
  await world.db.update(schema.wikis).set({ approvals: 9 })
  await core.files.upload(place.member, place.wikiId, { pageId: null, name: 'waits.png', description: '', data: await picture(), replace: false })
  const other = await build(world, ana, 'harrow')
  await world.db.insert(schema.transfers).values({ kind: 'export', status: 'ready', wikiId: place.wikiId, address: 'skerry', name: 'Skerry', path: 'archives/1' })
  await core.wikis.delete(ana, place.wikiId, right)
  world.pass({ days: 14, seconds: 1 })
  await expect(core.wikis.keep(ana, place.wikiId)).rejects.toEqual(problem('not-deleted'))
  await core.cleanUp()
  expect(await statusOf()).toBeUndefined()
  // Every table about a wiki now only knows the other one.
  const tables = await world.db.execute<{ name: string }>(sql`select table_name as name from information_schema.columns where table_schema = 'public' and column_name = 'wiki_id' and table_name <> 'sessions'`)
  for (const { name } of tables) {
    const rows = await world.db.execute<{ n: string }>(sql`select count(*) as n from ${sql.identifier(name)} where wiki_id is distinct from ${other.wikiId}`)
    // The installation has its own log, which keeps its two entries.
    expect(Number(rows[0]!.n), name).toBe(name === 'moderation_log' ? 2 : 0)
  }
  expect(await count('file_removals')).toBe(0)
  expect(await world.storedFiles()).toBe(await count('file_versions'))
  expect(await said()).toEqual(['wiki-removed skerry', 'wiki-deleted skerry'])
  await core.wikis.create(chief, { name: 'B', address: 'skerry', preset: 'open' })
})

test('goes on after a removal that failed', async () => {
  const other = await core.wikis.create(chief, { name: 'B', address: 'harrow', preset: 'open' })
  const files = await world.storedFiles()
  for (const [actor, id, address] of [[ana, place.wikiId, 'skerry'], [chief, other.id, 'harrow']] as const) await core.wikis.delete(actor, id, { ...right, address })
  world.pass({ days: 15 })
  await world.db.execute(sql.raw(`create function fail() returns trigger language plpgsql as $$ begin if old.address = 'skerry' then raise 'interrupted'; end if; return old; end $$`))
  await world.db.execute(sql`create trigger fail after delete on wikis for each row execute function fail()`)
  await core.cleanUp()
  expect([await statusOf(), await statusOf(other.id)]).toEqual(['deleted', undefined])
  expect(await world.storedFiles()).toBe(files)
  await world.db.execute(sql`drop trigger fail on wikis`)
  await core.cleanUp()
  expect(await statusOf()).toBeUndefined()
  expect(await world.storedFiles()).toBe(0)
})

test('leaves nothing behind of an upload that runs meanwhile', async () => {
  const data = await picture()
  const upload = (name: string) => core.files.upload(ana, place.wikiId, { pageId: null, name, description: '', data, replace: false })
  const uploads = Promise.allSettled(Array.from({ length: 12 }, async (_, index) => {
    await new Promise((resolve) => setTimeout(resolve, index * 10))
    return upload(`${index}.png`)
  }))
  await new Promise((resolve) => setTimeout(resolve, 60))
  await core.operator.deleteWiki(chief, place.wikiId, { reason: 'x', now: true })
  const results = await uploads
  expect(results.some(({ status }) => status === 'rejected')).toBe(true)
  world.pass({ days: 2 })
  await core.cleanUp()
  expect(await world.storedFiles()).toBe(0)
})

test('an operator gives a reason, and only operators take it back', async () => {
  await expect(core.operator.deleteWiki(chief, place.wikiId, { reason: ' ', now: false })).rejects.toEqual(problem('invalid', { field: 'reason' }))
  await core.operator.suspendWiki(chief, place.wikiId, 'Under review')
  await expect(core.wikis.delete(ana, place.wikiId, right)).rejects.toEqual(problem('wiki-suspended'))
  await core.operator.deleteWiki(chief, place.wikiId, { reason: 'Copied', now: false })
  await expect(core.wikis.open(ana, place.wikiId)).rejects.toEqual(problem('wiki-deleted', { details: { until: expect.any(Date), reason: 'Copied' } }))
  await expect(core.wikis.keep(ana, place.wikiId)).rejects.toEqual(problem('not-allowed', { message: expect.stringContaining('only they') }))
  await core.operator.resumeWiki(chief, place.wikiId)
  await core.operator.approve(chief, place.wikiId).catch(() => {})
  expect(await core.operator.findWiki(chief, 'skerry')).toMatchObject({ status: 'deleted', deleted: { reason: 'Copied' } })
  await core.wikis.keep(chief, place.wikiId)
  expect(await core.operator.findWiki(chief, 'skerry')).toMatchObject({ status: 'suspended', suspended: { reason: 'Under review' }, deleted: null })
})

test('an operator can take over what an owner deleted, without giving it more time', async () => {
  await core.wikis.delete(ana, place.wikiId, right)
  const { until } = (await core.wikis.mine(ana))[0]!.deleted!
  world.pass({ days: 3 })
  await core.operator.deleteWiki(chief, place.wikiId, { reason: 'Copied', now: false })
  expect((await core.wikis.mine(ana))[0]!.deleted).toEqual({ until, reason: 'Copied' })
  await core.wikis.keep(chief, place.wikiId)
  expect(await statusOf()).toBe('active')
  await core.operator.deleteWiki(chief, place.wikiId, { reason: 'Copied', now: true })
  expect(await statusOf()).toBeUndefined()
})

test('a wiki that waits for approval waits again afterwards', async () => {
  await world.db.update(schema.wikis).set({ status: 'pending' })
  await core.wikis.delete(ana, place.wikiId, right)
  expect(await core.operator.pending(chief)).toEqual([])
  await core.wikis.keep(ana, place.wikiId)
  expect(await statusOf()).toBe('pending')
})

test('declining a new wiki also removes images that wait there', async () => {
  await world.db.update(schema.wikis).set({ status: 'pending', approvals: 9 })
  await appoint(world, place.wikiId, place.member, 'member')
  await core.files.upload(place.member, place.wikiId, { pageId: null, name: 'waits.png', description: '', data: await picture(), replace: false })
  await core.operator.decline(chief, place.wikiId)
  await core.cleanUp()
  expect(await world.storedFiles()).toBe(0)
})

test('lets its only owner delete their account, and then nobody can bring it back', async () => {
  await core.wikis.delete(ana, place.wikiId, right)
  expect(await core.accounts.onlyOwnerOf(ana)).toEqual([])
  await core.accounts.remove(ana, PASSWORD)
  await core.operator.deleteWiki(chief, place.wikiId, { reason: 'x', now: false })
  await expect(core.wikis.keep(chief, place.wikiId)).rejects.toEqual(problem('no-owner'))
})

test('two people who delete and keep at once leave one clear state', async () => {
  const bea = await appoint(world, place.wikiId, await world.person('bea'), 'owner')
  for (let round = 0; round < 5; round++) {
    await core.wikis.delete(ana, place.wikiId, right).catch(() => {})
    await Promise.allSettled([core.wikis.keep(ana, place.wikiId), core.wikis.delete(bea, place.wikiId, right), core.pages.create(ana, place.wikiId, at(`p${round}`), content('x'))])
    const [wiki] = await world.db.select().from(schema.wikis)
    expect(wiki!.status === 'deleted').toBe(wiki!.deleteAt !== null)
    expect(wiki!.statusBefore).toBe(wiki!.status === 'deleted' ? 'active' : null)
  }
})
