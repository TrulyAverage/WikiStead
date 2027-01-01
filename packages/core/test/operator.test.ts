import { schema } from '@wikistead/db'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { Actor, Core } from '../src/index.ts'
import { build, CHANGES, type Place, READS } from './calls.ts'
import { appoint, at, cast, content, createWorld, PASSWORD, problem, type World } from './setup.ts'

let world: World
let core: Core
let ana: Actor
let olga: Actor
let place: Place
const setUp = async (options: Parameters<typeof createWorld>[0] = {}) => {
  world = await createWorld(options)
  core = world.core
  ana = await world.person('ana')
  await world.person('olga')
  await core.operator.appoint('olga', true)
  olga = (await world.signIn('olga')).actor
}
beforeEach(() => setUp())
afterEach(() => world.close())

const token = (url: string) => new URL(url).searchParams.get('token')!
const log = async () => (await core.operator.log(olga, {})).entries.map(({ action, target, details, actor }) => ({ action, by: actor && actor !== 'operator' && actor.name, target: target?.name, ...details }))

describe('a suspended wiki', () => {
  beforeEach(async () => { place = await build(world, ana) })

  test('refuses everything, whoever asks', async () => {
    const people = await cast(world, place.wikiId)
    await core.operator.suspendWiki(olga, place.wikiId, 'Spam farm')
    for (const [role, person] of Object.entries(people)) {
      const member = role !== 'visitor' && role !== 'user'
      for (const [name, run] of [...CHANGES, ...READS]) {
        const error = await run(core, person, place).catch((error: unknown) => error)
        // Some things ask visitors to sign in before they look at the wiki.
        if (role === 'visitor' && (error as { code?: string }).code === 'signed-out') continue
        expect(error, `${name} as ${role}`).toEqual(problem('wiki-suspended', { details: { reason: member ? 'Spam farm' : null } }))
      }
    }
    await expect(core.members.join(await world.person('joe'), place.wikiId)).rejects.toEqual(problem('wiki-suspended'))
  })

  test('works again as before when it is resumed', async () => {
    const picture = await core.files.find(ana, place.wikiId, 'a.png')
    await core.pages.setAccess(ana, place.page, {}, { view: 'member' })
    await core.files.upload(ana, place.wikiId, { pageId: place.page, name: 'b.png', description: '', data: await import('sharp').then(({ default: sharp }) => sharp({ create: { width: 8, height: 8, channels: 3, background: 'teal' } }).png().toBuffer()), replace: false })
    const signed = new URL((await core.files.find(ana, place.wikiId, 'b.png')).url)
    const open = async (url: URL) => {
      const file = await core.files.open(url.pathname.replace(/^\/(-\/files\/)?/, ''), { until: url.searchParams.get('until') ?? undefined, sign: url.searchParams.get('sign') ?? undefined })
      file?.stream.destroy()
      return file !== null
    }
    expect(signed.searchParams.has('sign')).toBe(true)
    expect(await Promise.all([open(new URL(picture.url)), open(signed)])).toEqual([true, true])
    await core.operator.setFrontPage(olga, ['skerry'])
    expect(await core.frontPage()).toHaveLength(1)
    await core.operator.suspendWiki(olga, place.wikiId, 'Spam farm')
    expect(await Promise.all([open(new URL(picture.url)), open(signed)])).toEqual([false, false])
    expect(await core.frontPage()).toEqual([])
    await expect(core.wikis.create(ana, { name: 'Again', address: 'skerry', preset: 'open' })).rejects.toEqual(problem('address-taken'))
    world.pass({ seconds: 1 })
    await core.operator.resumeWiki(olga, place.wikiId)
    expect(await Promise.all([open(new URL(picture.url)), open(signed)])).toEqual([true, true])
    expect(await core.frontPage()).toHaveLength(1)
    for (const [, run] of READS) await run(core, ana, place)
    expect(await log()).toEqual([
      { action: 'wiki-resumed', by: 'olga', target: undefined, wiki: 'skerry', name: 'Skerry' },
      { action: 'wiki-suspended', by: 'olga', target: undefined, wiki: 'skerry', name: 'Skerry', reason: 'Spam farm' },
    ])
    const own = (await core.log.list(ana, place.wikiId, { group: 'settings' })).entries
    expect(own.map(({ actor, action, details }) => [actor, action, details])).toEqual([['operator', 'wiki-resumed', {}], ['operator', 'wiki-suspended', { reason: 'Spam farm' }]])
    expect((await core.log.list(ana, place.wikiId, { person: 'olga' })).entries).toEqual([])
  })

  test('is found by its address, and only by operators', async () => {
    expect(await core.operator.findWiki(olga, ' Skerry ')).toEqual({
      id: place.wikiId, address: 'skerry', name: 'Skerry', status: 'active', suspended: null, deleted: null, exportRefused: null, cssOff: null, createdBy: 'ana', createdAt: expect.any(Date), members: 2, pages: expect.any(Number), owners: ['ana'],
    })
    for (const name of ['nothing', '\0']) await expect(core.operator.findWiki(olga, name)).rejects.toEqual(problem('no-wiki'))
    await expect(core.operator.suspendWiki(olga, place.wikiId, ' ')).rejects.toEqual(problem('invalid', { field: 'reason' }))
    await core.operator.suspendWiki(olga, place.wikiId, 'x')
    expect((await core.operator.findWiki(olga, 'skerry')).suspended).toEqual({ at: expect.any(Date), reason: 'x' })
    await expect(core.operator.suspendWiki(olga, place.wikiId, 'x')).rejects.toEqual(problem('already-suspended'))
    const { operator } = core
    for (const call of [
      operator.findWiki(ana, 'skerry'), operator.suspendWiki(ana, place.wikiId, 'x'), operator.resumeWiki(ana, place.wikiId), operator.findAccount(ana, 'olga'),
      operator.suspendAccount(ana, olga.accountId, 'x'), operator.resumeAccount(ana, olga.accountId), operator.log(ana, {}), operator.reports(ana, {}), operator.settleReports(ana, [], ''),
    ]) await expect(call).rejects.toEqual(problem('not-allowed'))
  })

  test('that waits for approval is approved or declined, not suspended', async () => {
    await world.db.update(schema.wikis).set({ status: 'pending' })
    await expect(core.operator.suspendWiki(olga, place.wikiId, 'x')).rejects.toEqual(problem('no-wiki'))
    await core.operator.approve(olga, place.wikiId)
    await world.db.update(schema.wikis).set({ status: 'pending' })
    world.pass({ seconds: 1 })
    await core.operator.decline(olga, place.wikiId)
    expect(await log()).toEqual([{ action: 'wiki-declined', by: 'olga', target: undefined, wiki: 'skerry', name: 'Skerry' }, { action: 'wiki-approved', by: 'olga', target: undefined, wiki: 'skerry', name: 'Skerry' }])
  })
})

describe('a suspended account', () => {
  test('cannot come in by any way', async () => {
    place = await build(world, ana)
    const { member } = place
    const { username } = member
    const { key, sessionId } = await world.signIn(username)
    const state = 'x'.repeat(43)
    const code = await core.sessions.createHandoff({ sessionId, address: 'skerry', state, returnTo: '/' })
    await world.db.update(schema.members).set({ role: 'admin' }).where(eq(schema.members.accountId, member.accountId))
    const guest = await world.person('guest')
    const { url } = await core.members.invite(member, place.wikiId)
    const foreign = (await core.members.invite(ana, place.wikiId)).url
    await core.accounts.changeEmail(member, PASSWORD, 'new@example.org')
    const change = world.lastMail('new@example.org').token
    await core.accounts.requestReset({ email: `${username}@example.org`, ip: '10.1.1.1' })
    await core.settled()
    const reset = world.lastMail(`${username}@example.org`).token
    const { id } = await core.pages.create(member, place.wikiId, at('theirs'), content('x'))

    await core.operator.suspendAccount(olga, member.accountId, 'Threats')
    expect(await core.sessions.read(key, null, '10.1.1.1')).toBeNull()
    await expect(core.sessions.redeemHandoff({ code, state, wikiId: place.wikiId })).rejects.toEqual(problem('link-expired'))
    const signIn = (password: string) => core.accounts.checkPassword({ login: username, password, ip: '10.1.1.1' })
    await expect(signIn(PASSWORD)).rejects.toEqual(problem('account-suspended', { message: 'This account is suspended. Reason: Threats' }))
    await expect(signIn('wrong')).rejects.toEqual(problem('wrong-login'))
    await expect(core.accounts.verifyEmail(change)).rejects.toEqual(problem('link-expired'))
    await expect(core.accounts.resetPassword(reset, 'another harbour')).rejects.toEqual(problem('link-expired'))
    await expect(core.members.acceptInvitation(guest, token(url))).rejects.toMatchObject({ name: 'Problem' })
    const mails = world.mails.length
    await core.accounts.requestReset({ email: `${username}@example.org`, ip: '10.1.1.1' })
    await core.settled()
    expect(world.mails.length).toBe(mails)
    // A request that began before the suspension gets no further.
    for (const [name, run] of [...CHANGES, ...READS]) await expect(run(core, member, place), name).rejects.toEqual(problem('account-suspended'))
    await expect(core.members.acceptInvitation(member, token(foreign))).rejects.toMatchObject({ name: 'Problem' })
    await expect(core.wikis.create(member, { name: 'X', address: 'another', preset: 'open' })).rejects.toMatchObject({ name: 'Problem' })
    expect(await core.pages.find(null, place.wikiId, at('theirs'))).toMatchObject({ kind: 'page', page: { id } })

    world.pass({ seconds: 1 })
    await core.operator.resumeAccount(olga, member.accountId)
    const { actor } = await world.signIn(username)
    await core.pages.create(actor, place.wikiId, at('back'), content('x'))
    expect((await log()).map(({ action, target }) => [action, target])).toEqual([['account-resumed', username], ['account-suspended', username]])
  })

  test('cannot be an operator', async () => {
    await expect(core.operator.suspendAccount(olga, olga.accountId, 'x')).rejects.toEqual(problem('not-allowed'))
    await core.operator.appoint('ana', true)
    await expect(core.operator.suspendAccount(olga, ana.accountId, 'x')).rejects.toEqual(problem('not-allowed'))
    await core.operator.appoint('ana', false)
    await core.operator.suspendAccount(olga, ana.accountId, 'x')
    await expect(core.operator.suspendAccount(olga, ana.accountId, 'x')).rejects.toEqual(problem('already-suspended'))
  })

  test('is found by name or address, with what matters before deciding', async () => {
    place = await build(world, ana)
    expect(await core.operator.findAccount(olga, ' ANA ')).toEqual({
      accountId: ana.accountId, username: 'ana', email: 'ana@example.org', verified: true, operator: false, createdAt: expect.any(Date), deleted: false, suspended: null,
      addresses: expect.any(Array), sharedWith: expect.any(Array), onlyOwnerOf: [{ address: 'skerry', name: 'Skerry' }],
    })
    expect((await core.operator.findAccount(olga, 'Ana@example.org')).username).toBe('ana')
    for (const name of ['nobody', 'nobody@example.org', '', '\0', '@']) await expect(core.operator.findAccount(olga, name)).rejects.toEqual(problem('no-account'))
  })
})

describe('addresses', () => {
  const rows = async (actor: Actor) => world.db.select({ address: schema.accountAddresses.address, day: schema.accountAddresses.day }).from(schema.accountAddresses).where(eq(schema.accountAddresses.accountId, actor.accountId))

  test('are noted once a day and deleted after 90 days', async () => {
    await world.db.delete(schema.accountAddresses)
    const { key } = await world.signIn('ana')
    await world.db.delete(schema.accountAddresses)
    for (let index = 0; index < 5; index++) await core.sessions.read(key, null, '192.0.2.1')
    expect(await rows(ana)).toHaveLength(1)
    await core.sessions.read(key, null, '192.0.2.2')
    // A home has a whole IPv6 network.
    await core.sessions.read(key, null, '2001:db8:1:2::1')
    await core.sessions.read(key, null, '2001:db8:1:2:ffff::9')
    expect((await rows(ana)).map(({ address }) => address).sort()).toEqual(['192.0.2.1', '192.0.2.2', '2001:db8:1:2::/64'])
    world.pass({ days: 1 })
    await core.sessions.read(key, null, '192.0.2.1')
    expect(await rows(ana)).toHaveLength(4)
    expect((await core.operator.findAccount(olga, 'ana')).addresses[0]).toEqual({ address: '192.0.2.1', days: [expect.any(String), expect.any(String)] })
    world.pass({ days: 89 })
    await core.cleanUp()
    expect(await rows(ana)).toHaveLength(4)
    world.pass({ days: 1 })
    await core.cleanUp()
    expect(await rows(ana)).toHaveLength(1)
  })

  test('show who else used them, and stay when the account is deleted', async () => {
    const sign = (username: string, ip: string) => core.accounts.signUp({ username, email: `${username}@example.org`, password: PASSWORD, ip })
    await sign('vera', '198.51.100.7')
    await sign('vito', '198.51.100.7')
    await sign('other', '198.51.100.8')
    expect((await core.operator.findAccount(olga, 'vera')).sharedWith).toEqual([{ username: 'vito', address: '198.51.100.7' }])
    const { actor } = await world.signIn('vito')
    await core.accounts.remove(actor, PASSWORD)
    const [other] = (await core.operator.findAccount(olga, 'vera')).sharedWith.filter(({ address }) => address === '198.51.100.7')
    expect(other!.username).toMatch(/^deleted-/)
    expect(await core.operator.findAccount(olga, other!.username)).toMatchObject({ deleted: true, addresses: expect.arrayContaining([expect.objectContaining({ address: '198.51.100.7' })]) })
  })
})

describe('limits', () => {
  const many = async (count: number, run: (index: number) => Promise<unknown>) => { for (let index = 0; index < count; index++) await run(index) }
  const tooMany = problem('too-many-attempts')
  const fill = (kind: string, count: number) => world.db.update(schema.rateLimits).set({ count }).where(eq(schema.rateLimits.key, kind))

  test('new accounts, and those whose work waits, can change less', async () => {
    const wiki = await core.wikis.create(ana, { name: 'Skerry', address: 'skerry', preset: 'open' })
    const [gus, mia] = [await world.person('gus'), await appoint(world, wiki.id, await world.person('mia'), 'moderator')]
    let pages = 0
    const write = (actor: Actor, wikiId = wiki.id) => core.pages.create(actor, wikiId, at(`p${pages++}`), content('x'))
    await many(15, () => write(gus))
    await expect(write(gus)).rejects.toEqual(tooMany)
    await many(20, () => write(mia))
    // The day has its own limit.
    world.pass({ minutes: 11 })
    await fill(`change-day:${wiki.id}:${gus.accountId}`, 99)
    await write(gus)
    await expect(write(gus)).rejects.toEqual(tooMany)
    world.pass({ days: 4 })
    await many(20, () => write(gus))
    await world.db.update(schema.wikis).set({ approvals: 50 }).where(eq(schema.wikis.id, wiki.id))
    world.pass({ minutes: 11 })
    await many(15, () => write(gus))
    await expect(write(gus)).rejects.toEqual(tooMany)
  })

  test('changes count together over all wikis', async () => {
    const wikis: string[] = []
    for (const address of ['one', 'two', 'three']) wikis.push((await core.wikis.create(ana, { name: 'Skerry', address, preset: 'open' })).id)
    const gus = await world.person('gus')
    await many(15, (index) => core.pages.create(gus, wikis[0]!, at(`p${index}`), content('x')))
    await many(15, (index) => core.pages.create(gus, wikis[1]!, at(`p${index}`), content('x')))
    await expect(core.pages.create(gus, wikis[2]!, at('p'), content('x'))).rejects.toEqual(tooMany)
    world.pass({ days: 4 })
    await core.pages.create(gus, wikis[2]!, at('p'), content('x'))
    await fill(`change-all:${gus.accountId}`, 119)
    await core.pages.create(gus, wikis[2]!, at('q'), content('x'))
    await expect(core.pages.create(gus, wikis[2]!, at('r'), content('x'))).rejects.toEqual(tooMany)
  })

  test('new accounts can create one wiki a day, others five', async () => {
    await world.close()
    await setUp({ fewWikis: true, wikiLimit: 20 })
    const create = (address: string) => core.wikis.create(ana, { name: 'Skerry', address, preset: 'open' })
    await create('first')
    await expect(create('second')).rejects.toEqual(tooMany)
    world.pass({ days: 4 })
    // An address that is taken does not count.
    await many(8, () => create('first').catch(() => {}))
    await many(5, (index) => create(`more-${index}`))
    await expect(create('sixth')).rejects.toEqual(tooMany)
  })

  test('a new account that is an operator counts as an old one', async () => {
    await world.close()
    await setUp({ fewWikis: true, wikiLimit: 20 })
    await core.operator.appoint('ana', true)
    const operator = (await world.signIn('ana')).actor
    await many(5, (index) => core.wikis.create(operator, { name: 'Skerry', address: `wiki-${index}`, preset: 'open' }))
    await expect(core.transfers.mayRestore(operator, { name: '', address: 'sixth' })).rejects.toEqual(tooMany)
  })

  test('one network can sign up 20 times a day', async () => {
    const sign = (index: number) => core.accounts.signUp({ username: `person${index}`, email: `p${index}@example.org`, password: PASSWORD, ip: '203.0.113.5' })
    await many(20, async (index) => {
      if (index % 5 === 0) world.pass({ minutes: 61 })
      await sign(index)
    })
    world.pass({ minutes: 61 })
    await expect(sign(20)).rejects.toEqual(tooMany)
    world.pass({ days: 1 })
    await sign(20)
  })
})

test('someone who is being suspended cannot leave an invitation behind', async () => {
  const wikiId = (await core.wikis.create(ana, { name: 'Skerry', address: 'skerry', preset: 'members' })).id
  let sent: Promise<unknown>
  await world.db.transaction(async (tx) => {
    await tx.update(schema.accounts).set({ suspendedAt: new Date() }).where(eq(schema.accounts.id, ana.accountId))
    sent = core.members.invite(ana, wikiId).then(() => 'sent', () => 'refused')
    await Promise.race([sent, new Promise((resolve) => setTimeout(resolve, 300))])
  })
  expect(await sent!).toBe('refused')
})
