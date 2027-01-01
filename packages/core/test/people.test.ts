import { schema } from '@wikistead/db'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, expect, test } from 'vitest'
import type { Actor, Core } from '../src/index.ts'
import { appoint, at, cast, content, createWorld, override, PASSWORD, problem, type World } from './setup.ts'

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

test('a profile tells everyone the role, and moderators the rest', async () => {
  const people = await cast(world, wikiId)
  await world.db.update(schema.wikis).set({ approvals: 3 })
  const bea = await appoint(world, wikiId, await world.person('bea'), 'member')
  await core.blocks.block(ana, wikiId, bea.accountId, { reason: 'Spam', until: null })
  await core.reverts.revert(ana, wikiId, bea.accountId, { since: null, until: null })
  for (const [role, person] of [...Object.entries(people), ['self', bea] as const]) {
    const moderates = ['moderator', 'admin', 'owner'].includes(role)
    const found = await core.people.find(person, wikiId, 'bea')
    expect([role, found]).toEqual([role, {
      accountId: bea.accountId, person: { name: 'bea', username: 'bea', deleted: false, imported: false }, role: 'member', joinedAt: expect.any(Date),
      standing: moderates || role === 'self' ? { waits: true, approved: 0, needed: 3 } : null,
      block: moderates || role === 'self' ? { reason: 'Spam', until: null, by: 'ana' } : null,
      reverts: moderates ? [expect.objectContaining({ by: expect.objectContaining({ name: 'ana' }) })] : [], mayModerate: moderates, mayForget: false,
    }])
  }
  expect(await core.people.find(people.moderator!, wikiId, 'admin1')).toMatchObject({ mayModerate: false })
  expect(await core.people.find(people.moderator!, wikiId, 'moderator1')).toMatchObject({ mayModerate: false })
})

test('someone without a role is known only by what the reader may see of them', async () => {
  const people = await cast(world, wikiId)
  const gus = await world.person('gus')
  const missing = problem('no-person')
  for (const person of Object.values(people)) for (const name of ['gus', 'nobody', '\0']) await expect(core.people.find(person, wikiId, name)).rejects.toEqual(missing)
  const { id } = await core.pages.create(gus, wikiId, at('tides'), content('x'))
  expect(await core.people.find(null, wikiId, ' Gus ')).toMatchObject({ role: null, joinedAt: null })
  await override(world, wikiId, { page: id }, { view: 'admin' })
  for (const [role, person] of Object.entries(people)) {
    if (role === 'admin' || role === 'owner') expect(await core.people.find(person, wikiId, 'gus')).toMatchObject({ role: null })
    else await expect(core.people.find(person, wikiId, 'gus'), role).rejects.toEqual(missing)
  }
})

test('moderators also find people whose work only waits, or who are blocked', async () => {
  const people = await cast(world, wikiId)
  const [gus, ida] = [await world.person('gus'), await world.person('ida')]
  await world.db.update(schema.wikis).set({ approvals: 3 })
  await core.pages.create(gus, wikiId, at('tides'), content('x'))
  await core.blocks.block(ana, wikiId, ida.accountId, { reason: 'x', until: null })
  for (const name of ['gus', 'ida']) {
    expect(await core.people.find(people.moderator!, wikiId, name)).toMatchObject({ role: null, mayModerate: true })
    await expect(core.people.find(people.trusted!, wikiId, name)).rejects.toEqual(problem('no-person'))
  }
})

test('a deleted account keeps a profile under its new name', async () => {
  const gus = await world.person('gus')
  await core.pages.create(gus, wikiId, at('tides'), content('x'))
  await core.accounts.remove(gus, PASSWORD)
  await expect(core.people.find(ana, wikiId, 'gus')).rejects.toEqual(problem('no-person'))
  const [account] = await world.db.select().from(schema.accounts).where(eq(schema.accounts.id, gus.accountId))
  expect(await core.people.find(ana, wikiId, account!.username)).toMatchObject({ person: { name: 'Deleted account', deleted: true }, mayModerate: true })
})
