import { schema } from '@wikistead/db'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { PRESETS } from '../src/index.ts'
import { createWorld, PASSWORD, problem, type World } from './setup.ts'

let world: World
beforeAll(async () => { world = await createWorld() })
afterAll(() => world.close())

const sign = (username: string, ip: string) =>
  world.core.accounts.signUp({ username, email: 'newcomer@example.org', password: PASSWORD, ip })
const settings = (name: string, joinPolicy: string, permissions: object, version: number) =>
  ({ name, description: '', lettering: 'sturdy', license: 'cc-by-sa-4.0', joinPolicy, approvals: 0, permissions, version })

test('trying taken usernames does not use up sign-ups or mails', async () => {
  await world.person('taken')
  for (let time = 0; time < 8; time++) await expect(sign('taken', '192.0.2.1')).rejects.toEqual(problem('username-taken'))
  await expect(sign('newcomer', '192.0.2.1')).resolves.toMatchObject({ mailed: true })
})

test('trying many usernames is limited all the same', async () => {
  for (let time = 0; time < 60; time++) await sign('taken', '192.0.2.2').catch(() => {})
  await expect(sign('taken', '192.0.2.2')).rejects.toEqual(problem('too-many-attempts'))
})

test('sign-in limits do not reveal whose address it is', async () => {
  await world.person('ana')
  const fail = (login: string) => world.core.accounts.checkPassword({ login, password: 'wrong password', ip: '192.0.2.3' })
  for (let time = 0; time < 10; time++) await expect(fail('ana')).rejects.toEqual(problem('wrong-login'))
  await expect(fail('ana')).rejects.toEqual(problem('too-many-attempts'))
  await expect(fail('ana@example.org')).rejects.toEqual(problem('wrong-login'))
})

test('a request sent again while it is accepted leaves nothing behind', async () => {
  const owner = await world.person('olga')
  const { id } = await world.core.wikis.create(owner, { name: 'Race', address: 'race', preset: 'members' })
  const people = await Promise.all(Array.from({ length: 12 }, (_, index) => world.person(`racer-${index}`)))
  for (const person of people) await world.core.members.join(person, id)
  await Promise.all(people.flatMap((person) => [
    world.core.members.answerRequest(owner, id, person.accountId, true), world.core.members.join(person, id),
  ]))
  expect(await world.core.members.requests(owner, id)).toEqual([])
})

test('people who asked can join by themselves once the wiki allows it', async () => {
  const owner = await world.person('pia')
  const { id } = await world.core.wikis.create(owner, { name: 'Policy', address: 'policy', preset: 'members' })
  const guest = await world.person('quin')
  await world.core.members.join(guest, id)
  expect((await world.core.wikis.open(guest, id)).requested).toBe(true)
  await world.core.wikis.updateSettings(owner, id, settings('Policy', 'automatic', PRESETS.open.permissions, 1))
  expect((await world.core.wikis.open(guest, id)).requested).toBe(false)
  expect(await world.core.members.join(guest, id)).toBe('joined')
})

test('members who may not read a wiki learn nothing new about it and can leave', async () => {
  const owner = await world.person('rita')
  const { id } = await world.core.wikis.create(owner, { name: 'Before', address: 'closing', preset: 'open' })
  const member = await world.person('stan')
  await world.core.members.join(member, id)
  await world.core.wikis.updateSettings(owner, id, settings('Secret Name', 'request', {
    view: 'admin', create: 'admin', edit: 'admin', rename: 'admin', delete: 'admin', upload: 'admin', moderate: 'admin', manage: 'admin',
  }, 1))
  expect(await world.core.wikis.mine(member)).toMatchObject([{ address: 'closing', name: 'closing', role: 'member' }])
  await expect(world.core.wikis.open(member, id)).rejects.toMatchObject({ code: 'private', details: { member: true } })
  await world.core.members.leave(member, id)
  expect(await world.core.wikis.mine(member)).toEqual([])
})

test('characters the database cannot store are no error', async () => {
  await expect(world.core.accounts.checkPassword({ login: 'a\0@example.org', password: PASSWORD, ip: '192.0.2.4' })).rejects.toEqual(problem('wrong-login'))
  await world.person('tom')
  const { sessionId } = await world.signIn('tom')
  await expect(world.core.sessions.createHandoff({ sessionId, address: '\0', state: 's'.repeat(43), returnTo: '/' })).rejects.toEqual(problem('no-wiki'))
  const operator = { ...await world.person('uli'), operator: true }
  await expect(world.core.operator.setFrontPage(operator, ['gone\0'])).rejects.toMatchObject({ name: 'Problem' })
})

test('long waits are given in hours and days', async () => {
  const owner = await world.person('vic')
  const { id } = await world.core.wikis.create(owner, { name: 'Wait', address: 'wait', preset: 'members' })
  const guest = await world.person('wim')
  for (let time = 0; time < 3; time++) await world.core.members.join(guest, id)
  await expect(world.core.members.join(guest, id)).rejects.toThrow('Try again in 7 days.')
})

test('signing out other devices keeps the wikis of this one', async () => {
  const actor = await world.person('xena')
  const { id } = await world.core.wikis.create(actor, { name: 'Own', address: 'own', preset: 'members' })
  const { sessionId } = await world.signIn('xena')
  const state = 's'.repeat(43)
  const enter = async (sessionId: string) => {
    const code = await world.core.sessions.createHandoff({ sessionId, address: 'own', state, returnTo: '/' })
    return (await world.core.sessions.redeemHandoff({ code, state, wikiId: id })).key
  }
  const [mine, other] = [await enter(sessionId), await enter((await world.signIn('xena')).sessionId)]
  await world.core.sessions.endOthers(actor, sessionId)
  expect(await world.core.sessions.read(mine, id, '10.9.9.9')).not.toBeNull()
  expect(await world.core.sessions.read(other, id, '10.9.9.9')).toBeNull()
  await world.core.accounts.changePassword(actor, sessionId, PASSWORD, 'another quiet harbour')
  expect(await world.core.sessions.read(mine, id, '10.9.9.9')).not.toBeNull()
})

test('cancelling an invitation is logged', async () => {
  const owner = await world.person('yann')
  const { id } = await world.core.wikis.create(owner, { name: 'Log', address: 'log', preset: 'members' })
  await world.core.members.invite(owner, id)
  const [invitation] = await world.core.members.invitations(owner, id)
  await world.core.members.cancelInvitation(owner, id, invitation!.id)
  expect((await world.db.select().from(schema.moderationLog)).map(({ action }) => action)).toContain('invitation-cancelled')
})
