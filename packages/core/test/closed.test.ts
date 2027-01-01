import { schema } from '@wikistead/db'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { Actor, Core } from '../src/index.ts'
import { build, CHANGES, type Place, READS } from './calls.ts'
import { appoint, cast, createWorld, PASSWORD, problem, type World } from './setup.ts'

let world: World
let core: Core
let ana: Actor
let place: Place
beforeEach(async () => {
  world = await createWorld()
  core = world.core
  ana = await world.person('ana')
  place = await build(world, ana)
})
afterEach(() => world.close())

test.each(['deleted', 'restoring'] as const)('nobody gets into a wiki that is %s', async (status) => {
  const people = await cast(world, place.wikiId)
  const picture = new URL((await core.files.find(ana, place.wikiId, 'a.png')).url)
  const signed = async () => core.files.open(picture.pathname.slice(1), {})
  expect(await signed()).not.toBeNull()
  const deleteAt = new Date(Date.now() + 1000)
  await world.db.update(schema.wikis).set({ status, deleteAt }).where(eq(schema.wikis.id, place.wikiId))
  for (const [role, person] of Object.entries(people)) {
    for (const [name, run] of [...CHANGES, ...READS]) {
      const error = await run(core, person, place).catch((error: unknown) => error)
      if (role === 'visitor' && (error as { code?: string }).code === 'signed-out') continue
      const member = role !== 'visitor' && role !== 'user'
      expect(error, `${name} as ${role}`).toEqual(problem(`wiki-${status}`, { details: status === 'deleted' && member ? { until: deleteAt, reason: null } : {} }))
    }
  }
  expect(await signed()).toBeNull()
  await expect(core.members.join(await world.person('joe'), place.wikiId)).rejects.toEqual(problem(`wiki-${status}`))
  expect(await core.frontPage()).toEqual([])
})

describe('an imported author', () => {
  let author: string
  const username = 'imported-1a2b3c4d'
  beforeEach(async () => {
    const [row] = await world.db.insert(schema.accounts).values({
      username, email: '', passwordHash: '', deletedAt: new Date(), importedInto: place.wikiId, importedName: 'zed', importedRole: 'owner',
    }).returning()
    author = row!.id
  })

  test('cannot sign in, and nobody can sign up as one', async () => {
    for (const login of [username, 'zed', '']) await expect(core.accounts.checkPassword({ login, password: '', ip: '10.1.1.1' })).rejects.toEqual(problem('wrong-login'))
    await expect(core.accounts.signUp({ username: 'imported-00000000', email: 'x@example.org', password: PASSWORD, ip: '10.1.1.1' })).rejects.toEqual(problem('invalid', { field: 'username' }))
  })

  test('gets no role, no block and no suspension', async () => {
    await expect(core.operator.appoint(username, true)).rejects.toEqual(problem('no-account'))
    await expect(core.members.setRole(ana, place.wikiId, author, 'admin')).rejects.toEqual(problem('not-a-member'))
    await expect(core.blocks.block(ana, place.wikiId, author, { reason: 'x', until: null })).rejects.toEqual(problem('not-allowed'))
    const olga = { ...await world.person('olga'), operator: true }
    await expect(core.operator.suspendAccount(olga, author, 'x')).rejects.toEqual(problem('no-account'))
    await expect(core.operator.findAccount(olga, 'zed')).rejects.toEqual(problem('no-account'))
  })

  test('is not the person who has the same name here', async () => {
    const zed = await appoint(world, place.wikiId, await world.person('zed'), 'member')
    expect(await core.people.find(ana, place.wikiId, 'zed')).toMatchObject({ accountId: zed.accountId, role: 'member' })
    await expect(core.people.find(ana, place.wikiId, username)).rejects.toEqual(problem('no-person'))
  })
})
