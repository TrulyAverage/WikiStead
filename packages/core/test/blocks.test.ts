import { schema } from '@wikistead/db'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { type Actor, ROLES, type Role } from '../src/index.ts'
import { build, CHANGES, type Place, READS } from './calls.ts'
import { appoint, at, cast, content, createWorld, problem, type World } from './setup.ts'

let world: World
let ana: Actor
let place: Place
beforeEach(async () => {
  world = await createWorld()
  ana = await world.person('ana')
  place = await build(world, ana)
})
afterEach(() => world.close())

const block = (target: Actor, by: Actor | null = ana, more: { reason?: string; until?: Date | null } = {}) =>
  world.core.blocks.block(by, place.wikiId, target.accountId, { reason: 'Spam', until: null, ...more })
const unblock = (target: Actor, by = ana) => world.core.blocks.unblock(by, place.wikiId, target.accountId)
const token = (url: string) => new URL(url).searchParams.get('token')!
const log = async () => (await world.db.select().from(schema.moderationLog).orderBy(schema.moderationLog.createdAt)).map(({ action, targetId, details }) => ({ action, targetId, ...details }))

describe('a blocked person', () => {
  test.each(CHANGES)('cannot use %s, whatever their role', async (_, run) => {
    const zed = await appoint(world, place.wikiId, await world.person('zed'), 'owner')
    await world.db.insert(schema.blocks).values({ wikiId: place.wikiId, accountId: zed.accountId, reason: 'Spam', blockedBy: ana.accountId })
    await expect(run(world.core, zed, place)).rejects.toEqual(problem('blocked', { details: { reason: 'Spam', until: null } }))
  })

  test('reads what everyone reads, and learns why', async () => {
    await block(place.member, ana, { reason: 'Spam in the guide' })
    for (const [, run] of READS) await run(world.core, place.member, place)
    expect(await world.core.wikis.open(place.member, place.wikiId)).toMatchObject({ role: 'visitor', block: { reason: 'Spam in the guide', until: null }, can: { view: true, edit: false } })
    expect((await world.core.wikis.open(ana, place.wikiId)).block).toBeNull()
  })

  test('cannot read a private wiki, nor its name', async () => {
    const hidden = await build(world, ana, 'hidden', 'private')
    await world.core.blocks.block(ana, hidden.wikiId, hidden.member.accountId, { reason: 'x', until: null })
    await expect(world.core.wikis.open(hidden.member, hidden.wikiId)).rejects.toEqual(problem('blocked'))
    await expect(world.core.pages.find(hidden.member, hidden.wikiId, at('tides'))).rejects.toEqual(problem('blocked'))
    expect((await world.core.wikis.mine(hidden.member)).find((wiki) => wiki.address === 'hidden')?.name).toBe('hidden')
  })

  test('is free again when the time is over', async () => {
    await block(place.member, ana, { until: new Date(Date.now() + 86_400_000) })
    await expect(world.core.pages.create(place.member, place.wikiId, at('a'), content('x'))).rejects.toEqual(problem('blocked'))
    await world.db.update(schema.blocks).set({ expiresAt: new Date(Date.now() - 1000) })
    await world.core.pages.create(place.member, place.wikiId, at('a'), content('x'))
    expect(await world.core.blocks.list(ana, place.wikiId)).toEqual([])
    world.pass({ days: 3 })
    await world.core.cleanUp()
    expect(await world.db.select().from(schema.blocks)).toEqual([])
  })

  test('finds no other way in', async () => {
    const guest = await world.person('guest')
    const url = (await world.core.members.invite(ana, place.wikiId)).url
    await world.core.members.join(guest, place.wikiId)
    await block(guest)
    expect(await world.core.members.requests(ana, place.wikiId)).toEqual([])
    await expect(world.core.members.acceptInvitation(guest, token(url))).rejects.toEqual(problem('blocked'))
    await expect(world.core.members.join(guest, place.wikiId)).rejects.toEqual(problem('blocked'))
    await block(place.member)
    await world.core.members.leave(place.member, place.wikiId)
    await expect(world.core.members.join(place.member, place.wikiId)).rejects.toEqual(problem('blocked'))
    await world.db.update(schema.wikis).set({ joinPolicy: 'automatic' })
    await expect(world.core.members.join(place.member, place.wikiId)).rejects.toEqual(problem('blocked'))
  })

  test('leaves no working invitations, and gets the old role back later', async () => {
    const mod = await appoint(world, place.wikiId, await world.person('mod'), 'moderator')
    const { url } = await world.core.members.invite(mod, place.wikiId)
    await block(mod)
    await expect(world.core.members.acceptInvitation(await world.person('guest'), token(url))).rejects.toEqual(problem('link-expired'))
    await unblock(mod)
    expect((await world.core.wikis.open(mod, place.wikiId)).role).toBe('moderator')
  })

  test('has nothing saved after the block', async () => {
    await world.db.update(schema.accounts).set({ createdAt: new Date(0) })
    const saves = Array.from({ length: 20 }, (_, index) => world.core.pages.create(place.member, place.wikiId, at(`page-${index}`), content('x')))
    const [, ...results] = await Promise.allSettled([block(place.member), ...saves])
    for (const result of results) if (result.status === 'rejected') expect(['blocked', 'busy']).toContain(result.reason.code)
    const count = async () => (await world.db.select().from(schema.pages)).length
    const before = await count()
    await expect(world.core.pages.create(place.member, place.wikiId, at('late'), content('x'))).rejects.toEqual(problem('blocked'))
    expect(await count()).toBe(before)
  })
})

describe('blocking', () => {
  test('is for moderators, and only for people below them', async () => {
    const [first, second] = [await cast(world, place.wikiId), {} as Record<Role, Actor>]
    for (const role of ROLES.slice(1)) {
      const actor = await world.person(`${role}2`)
      second[role] = role === 'user' ? actor : await appoint(world, place.wikiId, actor, role as 'member')
    }
    for (const own of ROLES) {
      for (const target of ROLES.slice(1)) {
        const result = await block(second[target], first[own]).then(() => 'ok', (error) => error.code)
        const allowed = ROLES.indexOf(own) >= ROLES.indexOf('moderator') && ROLES.indexOf(target) < ROLES.indexOf(own)
        expect([own, target, result]).toEqual([own, target, allowed ? 'ok' : own === 'visitor' ? 'signed-out' : 'not-allowed'])
        if (allowed) await unblock(second[target], first[own]!)
      }
    }
    await expect(block(first.moderator!, first.moderator)).rejects.toEqual(problem('not-allowed'))
  })

  test('is logged, listed and can be changed', async () => {
    const until = new Date(Date.now() + 86_400_000)
    await block(place.member, ana, { reason: ' Spam ', until })
    await block(place.member, ana, { reason: 'More spam' })
    expect(await world.core.blocks.list(ana, place.wikiId)).toEqual([
      expect.objectContaining({ accountId: place.member.accountId, reason: 'More spam', by: 'ana', until: null, mayUnblock: true }),
    ])
    await unblock(place.member)
    await unblock(place.member)
    const targetId = place.member.accountId
    expect((await log()).filter(({ action }) => action.includes('block'))).toEqual([
      { action: 'blocked', targetId, reason: 'Spam', until: until.toISOString() }, { action: 'blocked', targetId, reason: 'More spam', until: null },
      { action: 'unblocked', targetId },
    ])
    await expect(world.core.blocks.list(place.member, place.wikiId)).rejects.toEqual(problem('not-allowed'))
  })

  test('needs a reason, a time to come and an account', async () => {
    await expect(block(place.member, ana, { reason: ' ' })).rejects.toEqual(problem('invalid', { field: 'reason' }))
    for (const until of [new Date(0), new Date(NaN)]) await expect(block(place.member, ana, { until })).rejects.toEqual(problem('invalid', { field: 'until' }))
    await expect(world.core.blocks.block(ana, place.wikiId, crypto.randomUUID(), { reason: 'x', until: null })).rejects.toEqual(problem('no-account'))
    expect(await world.db.select().from(schema.blocks).where(eq(schema.blocks.wikiId, place.wikiId))).toEqual([])
  })
})
