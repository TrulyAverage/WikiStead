import { schema } from '@wikistead/db'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { type Actor, type MemberRole, PRESETS } from '../src/index.ts'
import { createWorld, problem, tally, type World } from './setup.ts'

let world: World
let owner: Actor
beforeEach(async () => {
  world = await createWorld()
  owner = await world.person('owner-ana')
})
afterEach(() => world.close())

const wikiOf = async (preset: 'open' | 'members' | 'private', address = 'skerry') =>
  (await world.core.wikis.create(owner, { name: 'Harrow Skerry', address, preset })).id
const add = (wikiId: string, actor: Actor, role: MemberRole) =>
  world.db.insert(schema.members).values({ wikiId, accountId: actor.accountId, role })
const roles = async (wikiId: string) =>
  Object.fromEntries((await world.core.members.list(owner, wikiId, {})).members.map((member) => [member.username, member.role]))
const log = async () => (await world.db.select().from(schema.moderationLog)).map((entry) => entry.action)
const invitationToken = async (actor: Actor, wikiId: string) => new URL((await world.core.members.invite(actor, wikiId)).url).searchParams.get('token')!

describe('joining', () => {
  test('is immediate on an open wiki', async () => {
    const wiki = await wikiOf('open')
    const bob = await world.person('bob')
    expect(await tally(5, () => world.core.members.join(bob, wiki))).toEqual({ ok: 5 })
    expect(await roles(wiki)).toEqual({ 'owner-ana': 'owner', bob: 'member' })
  })

  test('can need a request that a moderator answers', async () => {
    const wiki = await wikiOf('members')
    const [bob, mod] = [await world.person('bob'), await world.person('mod')]
    await add(wiki, mod, 'moderator')
    expect(await world.core.members.join(bob, wiki, ' I kept the tide tables. ')).toBe('requested')
    expect(await world.core.wikis.open(bob, wiki)).toMatchObject({ role: 'user', requested: true })
    expect(await world.core.members.requests(mod, wiki)).toEqual([expect.objectContaining({ username: 'bob', message: 'I kept the tide tables.' })])
    expect(await tally(2, () => world.core.members.answerRequest(mod, wiki, bob.accountId, true))).toEqual({ ok: 1, 'request-gone': 1 })
    expect(await roles(wiki)).toMatchObject({ bob: 'member' })
    expect(await world.core.members.join(bob, wiki)).toBe('joined')
    expect(await log()).toEqual(['request-accepted'])
  })

  test('declining leaves no mark, but asking is limited', async () => {
    const wiki = await wikiOf('members')
    const bob = await world.person('bob')
    for (let i = 0; i < 3; i++) {
      await world.core.members.join(bob, wiki)
      await world.core.members.answerRequest(owner, wiki, bob.accountId, false)
    }
    await expect(world.core.members.join(bob, wiki)).rejects.toEqual(problem('too-many-attempts'))
    expect(await world.core.wikis.open(bob, wiki)).toMatchObject({ role: 'user', requested: false })
  })

  test('a private wiki reveals nothing', async () => {
    const wiki = await wikiOf('private')
    const bob = await world.person('bob')
    for (const actor of [null, bob]) {
      for (const attempt of [() => world.core.wikis.open(actor, wiki), () => world.core.members.list(actor, wiki, {})]) {
        const error = await attempt().catch((error) => error)
        expect(error).toEqual(problem('private', { details: { joinPolicy: 'invitation', member: false, requested: false } }))
        expect(JSON.stringify([error, error.message])).not.toMatch(/Harrow|owner-ana/)
      }
    }
    await expect(world.core.members.join(bob, wiki)).rejects.toEqual(problem('invitation-needed'))
  })

  test('needs a confirmed address', async () => {
    const wiki = await wikiOf('open')
    const bob = await world.person('bob', { confirmed: false })
    await expect(world.core.members.join(bob, wiki)).rejects.toEqual(problem('unverified'))
    expect(await world.core.wikis.open(bob, wiki)).toMatchObject({ role: 'visitor', can: { edit: false } })
  })
})

describe('invitations', () => {
  test('let one person in, without revealing the token', async () => {
    const wiki = await wikiOf('private')
    const people = await Promise.all(Array.from({ length: 10 }, (_, i) => world.person(`guest${i}`)))
    const token = await invitationToken(owner, wiki)
    expect(JSON.stringify(await world.db.select().from(schema.invitations))).not.toContain(token)
    expect(await world.core.members.readInvitation(token)).toEqual({ wikiName: 'Harrow Skerry', invitedBy: 'owner-ana' })
    expect(await tally(10, (i) => world.core.members.acceptInvitation(people[i]!, token))).toEqual({ ok: 1, 'link-expired': 9 })
    expect(Object.keys(await roles(wiki))).toHaveLength(2)
  })

  test('are mailed when an address is given, and listed until used', async () => {
    const wiki = await wikiOf('private')
    const { url, mailed } = await world.core.members.invite(owner, wiki, 'Bob@example.org')
    expect(mailed).toBe(true)
    expect(world.lastMail('bob@example.org').text).toContain(url)
    expect(world.lastMail('bob@example.org').text).toContain('Harrow Skerry')
    const [listed] = await world.core.members.invitations(owner, wiki)
    expect(listed).toMatchObject({ email: 'bob@example.org', invitedBy: 'owner-ana' })
    await world.core.members.cancelInvitation(owner, wiki, listed!.id)
    await expect(world.core.members.readInvitation(new URL(url).searchParams.get('token')!)).rejects.toEqual(problem('link-expired'))
  })

  test('expire after 7 days', async () => {
    const wiki = await wikiOf('private')
    const bob = await world.person('bob')
    const token = await invitationToken(owner, wiki)
    world.pass({ days: 7, seconds: 1 })
    await expect(world.core.members.acceptInvitation(bob, token)).rejects.toEqual(problem('link-expired'))
    await expect(world.core.members.readInvitation(token)).rejects.toEqual(problem('link-expired'))
  })

  test('leave existing members as they are and stay usable', async () => {
    const wiki = await wikiOf('private')
    const [boss, bob] = [await world.person('boss'), await world.person('bob')]
    await add(wiki, boss, 'admin')
    const token = await invitationToken(owner, wiki)
    expect(await world.core.members.acceptInvitation(boss, token)).toEqual({ address: 'skerry' })
    expect(await roles(wiki)).toMatchObject({ boss: 'admin' })
    await world.core.members.acceptInvitation(bob, token)
    expect(await roles(wiki)).toMatchObject({ bob: 'member' })
  })

  test('answer an open request, and stop when their sender may no longer invite', async () => {
    const wiki = await wikiOf('members')
    const [mod, bob, cleo] = [await world.person('mod'), await world.person('bob'), await world.person('cleo')]
    await add(wiki, mod, 'moderator')
    await world.core.members.join(bob, wiki)
    await world.core.members.acceptInvitation(bob, await invitationToken(mod, wiki))
    expect(await world.core.members.requests(owner, wiki)).toEqual([])
    const token = await invitationToken(mod, wiki)
    await world.core.members.setRole(owner, wiki, mod.accountId, 'member')
    await expect(world.core.members.acceptInvitation(cleo, token)).rejects.toEqual(problem('link-expired'))
  })
})

describe('roles', () => {
  test('changing one is logged and counts at once', async () => {
    const wiki = await wikiOf('members')
    const bob = await world.person('bob')
    await add(wiki, bob, 'member')
    await world.core.members.setRole(owner, wiki, bob.accountId, 'moderator')
    expect(await world.core.wikis.open(bob, wiki)).toMatchObject({ role: 'moderator', can: { moderate: true, manage: false } })
    await world.core.members.setRole(owner, wiki, bob.accountId, 'member')
    await expect(world.core.members.requests(bob, wiki)).rejects.toEqual(problem('not-allowed'))
    expect(await world.db.select().from(schema.moderationLog)).toContainEqual(
      expect.objectContaining({ action: 'role', actorId: owner.accountId, targetId: bob.accountId, details: { from: 'member', to: 'moderator' } }))
  })

  test('admins cannot make, change or remove admins', async () => {
    const wiki = await wikiOf('members')
    const [boss, other, bob] = [await world.person('boss'), await world.person('other'), await world.person('bob')]
    await add(wiki, boss, 'admin'); await add(wiki, other, 'admin'); await add(wiki, bob, 'member')
    const no = problem('not-allowed')
    await expect(world.core.members.setRole(boss, wiki, bob.accountId, 'admin')).rejects.toEqual(no)
    await expect(world.core.members.setRole(boss, wiki, other.accountId, 'member')).rejects.toEqual(no)
    await expect(world.core.members.remove(boss, wiki, other.accountId)).rejects.toEqual(no)
    await expect(world.core.members.remove(boss, wiki, owner.accountId)).rejects.toEqual(no)
    await world.core.members.setRole(boss, wiki, bob.accountId, 'moderator')
    const seen = (await world.core.members.list(boss, wiki, {})).members
    expect(Object.fromEntries(seen.map((member) => [member.username, [member.mayGive, member.mayRemove]]))).toEqual({
      'owner-ana': [[], false], boss: [[], false], other: [[], false], bob: [['member', 'trusted', 'moderator'], true],
    })
    await expect(world.core.members.setRole(owner, wiki, bob.accountId, 'visitor' as never)).rejects.toEqual(problem('invalid', { field: 'role' }))
    const stranger = await world.person('stranger')
    await expect(world.core.members.setRole(owner, wiki, stranger.accountId, 'member')).rejects.toEqual(problem('not-a-member'))
  })

  test('a removed member loses access at once', async () => {
    const wiki = await wikiOf('private')
    const bob = await world.person('bob')
    await add(wiki, bob, 'member')
    expect(await world.core.wikis.open(bob, wiki)).toMatchObject({ name: 'Harrow Skerry' })
    await world.core.members.remove(owner, wiki, bob.accountId)
    await expect(world.core.wikis.open(bob, wiki)).rejects.toEqual(problem('private'))
    expect(await log()).toEqual(['removed'])
  })

  test('a wiki always keeps an owner', async () => {
    const wiki = await wikiOf('members')
    await expect(world.core.members.leave(owner, wiki)).rejects.toEqual(problem('last-owner'))
    await expect(world.core.members.setRole(owner, wiki, owner.accountId, 'admin')).rejects.toEqual(problem('last-owner'))
    await expect(world.core.members.remove(owner, wiki, owner.accountId)).rejects.toEqual(problem('last-owner'))
    const bob = await world.person('bob')
    await add(wiki, bob, 'owner')
    await world.core.members.leave(owner, wiki)
    expect((await world.core.members.list(bob, wiki, {})).members.map((member) => member.role)).toEqual(['owner'])
  })

  test('two owners demoting each other, or leaving, at once leave one', async () => {
    const wiki = await wikiOf('members')
    const bob = await world.person('bob')
    await add(wiki, bob, 'owner')
    const set = (role: 'owner') => world.db.insert(schema.members)
      .values([owner, bob].map(({ accountId }) => ({ wikiId: wiki, accountId, role })))
      .onConflictDoUpdate({ target: [schema.members.wikiId, schema.members.accountId], set: { role } })
    for (let i = 0; i < 50; i++) {
      await set('owner')
      await tally(2, (n) => {
        const [actor, target] = n ? [owner, bob] : [bob, owner]
        return i % 2 ? world.core.members.leave(actor, wiki) : world.core.members.setRole(actor, wiki, target.accountId, 'member')
      })
      const rows = await world.db.select().from(schema.members)
      expect(rows.filter((row) => row.role === 'owner'), `round ${i}`).toHaveLength(1)
    }
  })
})

test('the list is ordered by role, searchable and comes in parts', async () => {
  const wiki = await wikiOf('members')
  const people = await world.db.insert(schema.accounts)
    .values(Array.from({ length: 120 }, (_, i) => ({ username: `guest-${String(i).padStart(3, '0')}`, email: `g${i}@example.org`, passwordHash: 'x' }))).returning()
  await world.db.insert(schema.members).values(people.map(({ id }, i) => ({ wikiId: wiki, accountId: id, role: i === 77 ? 'moderator' as const : 'member' as const })))
  const seen: string[] = []
  let after: string | undefined
  do {
    const part = await world.core.members.list(null, wiki, after ? { after } : {})
    seen.push(...part.members.map((member) => member.username))
    after = part.next ?? undefined
  } while (after)
  expect(seen).toHaveLength(121)
  expect(new Set(seen).size).toBe(121)
  expect(seen.slice(0, 3)).toEqual(['owner-ana', 'guest-077', 'guest-000'])
  const search = async (text: string) => (await world.core.members.list(null, wiki, { search: text })).members.map((member) => member.username)
  expect(await search(' GUEST-01')).toHaveLength(10)
  expect(await search('%')).toEqual([])
  expect(await search('_')).toEqual([])
  for (const after of ['', 'nonsense', 'king.bob', '\0']) await world.core.members.list(null, wiki, { after })
})

describe('who may do what', () => {
  const EVERYONE = ['nobody', 'unverified', 'user', 'member', 'trusted', 'moderator', 'admin', 'owner', 'operator'] as const
  type Who = typeof EVERYONE[number]
  const from = (who: Who) => EVERYONE.slice(EVERYONE.indexOf(who)).filter((name) => name !== 'operator')

  test('matches the list', async () => {
    const wiki = await wikiOf('members')
    const actors = { nobody: null, owner } as Record<Who, Actor | null>
    actors.unverified = await world.person('unverified', { confirmed: false })
    for (const name of ['user', 'member', 'trusted', 'moderator', 'admin'] as const) {
      actors[name] = await world.person(`a-${name}`)
      if (name !== 'user') await add(wiki, actors[name], name)
    }
    await world.person('olga')
    await world.core.operator.appoint('olga', true)
    actors.operator = (await world.signIn('olga')).actor

    const target = await world.person('target')
    const reset = async () => {
      await world.db.delete(schema.rateLimits)
      await world.db.insert(schema.members).values({ wikiId: wiki, accountId: target.accountId, role: 'member' })
        .onConflictDoUpdate({ target: [schema.members.wikiId, schema.members.accountId], set: { role: 'member' } })
      await world.db.delete(schema.joinRequests)
      await world.db.insert(schema.joinRequests).values({ wikiId: wiki, accountId: target.accountId })
    }
    const settings = async () => ({ name: 'Skerry', description: '', lettering: 'wide', license: 'cc0-1.0', joinPolicy: 'request', approvals: 0, permissions: PRESETS.members.permissions,
      version: (await world.db.select().from(schema.wikis))[0]!.settingsVersion })
    const { core } = world

    const table: [string, Who[], (actor: Actor | null) => Promise<unknown>][] = [
      ['open', [...EVERYONE], (actor) => core.wikis.open(actor, wiki)],
      ['list members', [...EVERYONE], (actor) => core.members.list(actor, wiki, {})],
      ['requests', from('moderator'), (actor) => core.members.requests(actor, wiki)],
      ['answer request', from('moderator'), (actor) => core.members.answerRequest(actor, wiki, target.accountId, false)],
      ['invite', from('moderator'), (actor) => core.members.invite(actor, wiki)],
      ['invitations', from('moderator'), (actor) => core.members.invitations(actor, wiki)],
      ['cancel invitation', from('moderator'), (actor) => core.members.cancelInvitation(actor, wiki, target.accountId)],
      ['set role', from('admin'), (actor) => core.members.setRole(actor, wiki, target.accountId, 'trusted')],
      ['remove', from('admin'), (actor) => core.members.remove(actor, wiki, target.accountId)],
      ['settings', from('admin'), async (actor) => core.wikis.updateSettings(actor, wiki, await settings())],
      ['read settings', from('admin'), (actor) => core.wikis.settings(actor, wiki)],
      ['join', [...from('user'), 'operator'], (actor) => core.members.join(actor, wiki)],
      ['pending wikis', ['operator'], (actor) => core.operator.pending(actor)],
      ['front page picks', ['operator'], (actor) => core.operator.frontPage(actor)],
      ['set front page', ['operator'], (actor) => core.operator.setFrontPage(actor, [])],
      ['own wikis', EVERYONE.slice(1), (actor) => core.wikis.mine(actor)],
      ['create', [...from('user'), 'operator'], (actor) => core.wikis.create(actor, { name: 'New', address: `new-${actor?.username ?? 'x'}`, preset: 'open' })],
    ]
    for (const [name, allowed, run] of table) {
      for (const who of EVERYONE) {
        await reset()
        const result = await run(actors[who]).then(() => 'yes', (error) => error.code ?? String(error))
        expect(`${name} as ${who}: ${allowed.includes(who) ? 'yes' : 'no'}`).toBe(
          `${name} as ${who}: ${['not-allowed', 'signed-out', 'unverified'].includes(result) ? 'no' : result}`)
      }
    }
  })
})
