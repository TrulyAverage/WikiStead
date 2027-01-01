import { schema } from '@wikistead/db'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, expect, test } from 'vitest'
import type { Actor, Core } from '../src/index.ts'
import { appoint, at, cast, content, createWorld, override, problem, type World } from './setup.ts'

let world: World
let core: Core
let ana: Actor
let wikiId: string
beforeEach(async () => {
  world = await createWorld()
  core = world.core
  ana = await world.person('ana')
  wikiId = (await core.wikis.create(ana, { name: 'Skerry', address: 'skerry', preset: 'open' })).id
})
afterEach(() => world.close())

const entries = async (actor: Actor | null, filter: Parameters<Core['log']['list']>[2] = {}) => (await core.log.list(actor, wikiId, filter)).entries

test('people who moderate can read the log and filter it', async () => {
  const people = await cast(world, wikiId)
  const bea = await appoint(world, wikiId, await world.person('bea'), 'member')
  await core.members.setRole(people.owner!, wikiId, bea.accountId, 'trusted')
  world.pass({ seconds: 1 })
  await core.blocks.block(people.moderator!, wikiId, bea.accountId, { reason: 'Spam', until: null })
  world.pass({ seconds: 1 })
  const { id } = await core.pages.create(ana, wikiId, at('tides'), content('x'))
  await core.pages.setAccess(ana, id, {}, { edit: 'member' })
  for (const role of ['visitor', 'user', 'member', 'trusted'] as const) await expect(entries(people[role])).rejects.toMatchObject({ name: 'Problem' })
  for (const role of ['moderator', 'admin', 'owner'] as const) expect((await entries(people[role])).map(({ action }) => action)).toEqual(['page-access', 'blocked', 'role'])
  expect((await entries(ana))[1]).toEqual({
    id: expect.any(String), at: expect.any(Date), actor: { name: 'moderator1', username: 'moderator1', deleted: false, imported: false }, action: 'blocked',
    target: { name: 'bea', username: 'bea', deleted: false, imported: false }, details: { reason: 'Spam', until: null }, page: null, hidden: false, imported: false,
  })
  const actions = async (filter: Parameters<Core['log']['list']>[2]) => (await entries(ana, filter)).map(({ action }) => action)
  expect(await actions({ group: 'people' })).toEqual(['role'])
  expect(await actions({ group: 'pages' })).toEqual(['page-access'])
  expect(await actions({ group: 'moderation' })).toEqual(['blocked'])
  expect(await actions({ group: 'settings' })).toEqual([])
  expect(await actions({ person: ' Bea ' })).toEqual(['blocked', 'role'])
  expect(await actions({ person: 'moderator1', group: 'moderation' })).toEqual(['blocked'])
  expect(await actions({ person: '\0' })).toEqual([])
})

test('an entry about a page someone may not open does not name it', async () => {
  const people = await cast(world, wikiId)
  const { id } = await core.pages.create(ana, wikiId, at('secret'), content('x'))
  await core.pages.rename(ana, id, { to: at('plan'), keepRedirect: true, summary: '' })
  await core.pages.removeOldAddress(ana, id, at('secret'))
  await core.pages.removeOldAddress(ana, id, at('secret'))
  const removal = { action: 'old-address-removed', hidden: false, page: 'open', details: { page: 'plan', pageId: id, address: 'secret' } }
  expect(await entries(people.moderator!)).toEqual([expect.objectContaining(removal)])
  await override(world, wikiId, { page: id }, { view: 'admin' })
  expect(await entries(people.moderator!)).toEqual([expect.objectContaining({ action: 'old-address-removed', hidden: true, page: null, details: {}, actor: expect.objectContaining({ name: 'ana' }) })])
  expect(await entries(people.admin!)).toEqual([expect.objectContaining(removal)])
  await core.pages.delete(ana, id, '')
  expect(await entries(people.admin!)).toEqual([expect.objectContaining({ ...removal, page: 'deleted' })])
  await core.pages.removeForever(ana, id)
  expect((await entries(people.owner!)).map(({ hidden, details }) => [hidden, details.page])).toEqual([[false, 'plan'], [false, 'plan']])
  expect((await entries(people.admin!)).map(({ hidden, details }) => [hidden, details])).toEqual([[true, {}], [true, {}]])
})

test('a declined page is named only to those who could have opened it', async () => {
  const people = await cast(world, wikiId)
  await world.db.update(schema.wikis).set({ approvals: 3 })
  const gus = await world.person('gus')
  const { id } = await core.pages.create(gus, wikiId, at('staff:plan'), content('x'))
  await core.waiting.decline(ana, id, { version: 1, reason: 'No' })
  expect(await entries(people.moderator!)).toEqual([expect.objectContaining({ hidden: false, page: null, details: { kind: 'create', page: 'staff:plan', reason: 'No' } })])
  await override(world, wikiId, { category: 'staff' }, { view: 'admin' })
  expect(await entries(people.moderator!)).toEqual([expect.objectContaining({ hidden: true, details: {} })])
})

test('settled reports are in the log', async () => {
  const { id } = await core.pages.create(ana, wikiId, at('tides'), content('x'))
  const settle = async (about: { page: string } | { person: string }) => {
    await core.reports.send(null, wikiId, { about, text: 'x', ip: '10.1.1.1' })
    const [group] = (await core.reports.list(ana, wikiId, {})).groups
    await core.reports.settle(ana, wikiId, group!.reports.map(({ id }) => id), 'Fine')
    world.pass({ seconds: 1 })
  }
  await settle({ page: id })
  await settle({ person: 'ana' })
  expect(await entries(ana)).toEqual([
    expect.objectContaining({ action: 'reports-settled', target: expect.objectContaining({ name: 'ana' }), details: { reports: 1, note: 'Fine' } }),
    expect.objectContaining({ action: 'reports-settled', target: null, page: 'open', details: { reports: 1, note: 'Fine', page: 'tides', pageId: id } }),
  ])
})

test('the log comes in parts', async () => {
  await world.db.insert(schema.moderationLog).values(Array.from({ length: 120 }, (_, index) => ({ wikiId, actorId: ana.accountId, action: 'invited', createdAt: new Date(1_000_000_000_000 + Math.floor(index / 7) * 1000) })))
  const seen: string[] = []
  let before: string | undefined
  do {
    const part = await core.log.list(ana, wikiId, { before })
    seen.push(...part.entries.map(({ id }) => id))
    before = part.next ?? undefined
  } while (before)
  expect(new Set(seen).size).toBe(120)
  expect(seen).toHaveLength(120)
  await world.db.delete(schema.moderationLog).where(eq(schema.moderationLog.wikiId, wikiId))
  await expect(core.log.list({ ...ana, accountId: '00000000-0000-4000-8000-000000000000' }, wikiId, {})).rejects.toEqual(problem('not-allowed'))
})
