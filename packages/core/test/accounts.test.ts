import { schema } from '@wikistead/db'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { createWorld, PASSWORD, problem, tally, type World } from './setup.ts'

let world: World
beforeEach(async () => { world = await createWorld() })
afterEach(() => world.close())

const input = (username: string, more: object = {}) =>
  ({ username, email: `${username}@example.org`, password: PASSWORD, ip: '192.0.2.1', ...more })
const signUp = (username: string, more?: object) => world.core.accounts.signUp(input(username, more))
const check = (login: string, password = PASSWORD, ip = '192.0.2.1') => world.core.accounts.checkPassword({ login, password, ip })
const tokenFor = (name: string) => world.lastMail(`${name}@example.org`).token

describe('signing up', () => {
  test('creates an account that can sign in and is confirmed by mail', async () => {
    await signUp('ana')
    expect((await world.signIn('ana')).actor).toMatchObject({ username: 'ana', verified: false, operator: false })
    await world.core.accounts.verifyEmail(tokenFor('ana'))
    expect((await world.signIn('ana')).actor.verified).toBe(true)
  })

  test('checks names, addresses and passwords', async () => {
    for (const username of ['ab', 'a'.repeat(31), 'an a', '-ana', 'ana-', 'a--b', 'аna', 'ana_b', 'admin', '']) {
      await expect(signUp('ana', { username }), username).rejects.toEqual(problem('invalid', { field: 'username' }))
    }
    for (const email of ['', 'ana', 'ana@', '@example.org', 'ana@example', 'a b@example.org', 'ana@example.org\nBcc: x@example.org', 'a@b@example.org', `${'a'.repeat(250)}@example.org`, 'ana,bo@example.org']) {
      await expect(signUp('ana', { email }), email).rejects.toEqual(problem('invalid', { field: 'email' }))
    }
    for (const password of ['', 'too short', 'x'.repeat(201)]) {
      await expect(signUp('ana', { password }), password).rejects.toEqual(problem('invalid', { field: 'password' }))
    }
    await expect(signUp('anastasia-k', { password: 'Anastasia-K' })).rejects.toEqual(problem('invalid', { field: 'password' }))
    expect(world.mails).toEqual([])
  })

  test('ignores capitals and outer spaces in names and addresses', async () => {
    await signUp('ana', { username: ' Ana ', email: ' Ana@Example.org ' })
    await world.core.accounts.verifyEmail(world.lastMail('ana@example.org').token)
    expect(await check('ANA')).toBe(await check('ANA@example.ORG'))
    await expect(signUp('ana', { email: 'other@example.org' })).rejects.toEqual(problem('username-taken', { field: 'username' }))
  })

  test('gives one of many people the same username', async () => {
    expect(await tally(20, (i) => signUp('ana', { email: `ana${i}@example.org`, ip: `192.0.2.${i}` })))
      .toEqual({ ok: 1, 'username-taken': 19 })
  })

  test('does not reveal that an address has an account', async () => {
    await world.person('ana')
    await signUp('bob', { email: 'ana@example.org' })
    // To the person signing up everything looks as it does for a free address.
    expect((await world.signIn('bob')).actor).toMatchObject({ username: 'bob', verified: false })
    const mail = world.lastMail('ana@example.org')
    expect(mail.text).toMatch(/already have an account/)
    expect(mail.text).toContain('ana')
    expect(mail.token).toBe('')
    // The address still belongs to ana.
    await world.core.accounts.requestReset({ email: 'ana@example.org', ip: '192.0.2.8' })
    await world.core.settled()
    expect(world.lastMail('ana@example.org').text).toContain('ana')
    expect((await world.signIn('ana')).actor.verified).toBe(true)
  })

  test('an unconfirmed account cannot keep an address from its owner', async () => {
    await signUp('squatter', { email: 'ana@example.org' })
    const squatterToken = tokenFor('ana')
    await signUp('ana', { ip: '192.0.2.2' })
    await world.core.accounts.verifyEmail(tokenFor('ana'))
    await expect(world.core.accounts.verifyEmail(squatterToken)).rejects.toEqual(problem('email-taken'))
    await expect(world.core.accounts.resendVerification((await world.signIn('ana')).actor)).rejects.toEqual(problem('already-verified'))
  })

  test('is limited per IP address, and a whole IPv6 network counts as one', async () => {
    for (let i = 0; i < 5; i++) await signUp(`ana${i}`, { ip: `2001:db8:1:2:${i}::1` })
    await expect(signUp('ana5', { ip: '2001:db8:1:2:ffff::9' })).rejects.toEqual(problem('too-many-attempts'))
    await signUp('ana6', { ip: '2001:db8:1:3::1' })
    world.pass({ minutes: 61 })
    await signUp('ana5', { ip: '2001:db8:1:2::1' })
  })

  test('still creates the account when mail fails', async () => {
    const broken = await createWorld({ mailer: { send: async () => { throw new Error('no route') } } })
    expect(await broken.core.accounts.signUp(input('ana'))).toMatchObject({ mailed: false })
    await expect(broken.core.accounts.resendVerification((await broken.signIn('ana')).actor)).rejects.toEqual(problem('mail-failed'))
    await broken.close()
  })
})

describe('mailed links', () => {
  test('work once, for a limited time, and invented ones fail alike', async () => {
    await signUp('ana')
    const first = tokenFor('ana')
    await expect(world.core.accounts.verifyEmail('invented')).rejects.toEqual(problem('link-expired'))
    await world.core.accounts.resendVerification((await world.signIn('ana')).actor)
    await expect(world.core.accounts.verifyEmail(first)).rejects.toEqual(problem('link-expired'))
    world.pass({ hours: 24, seconds: 1 })
    await expect(world.core.accounts.verifyEmail(tokenFor('ana'))).rejects.toEqual(problem('link-expired'))
    await world.core.accounts.resendVerification((await world.signIn('ana')).actor)
    const token = tokenFor('ana')
    expect(await tally(5, () => world.core.accounts.verifyEmail(token))).toEqual({ ok: 1, 'link-expired': 4 })
  })

  test('one kind of link cannot be used as another', async () => {
    await signUp('ana')
    await expect(world.core.accounts.resetPassword(tokenFor('ana'), 'another password')).rejects.toEqual(problem('link-expired'))
  })

  test('are limited per address', async () => {
    await signUp('ana')
    const { actor } = await world.signIn('ana')
    await world.core.accounts.resendVerification(actor)
    await world.core.accounts.resendVerification(actor)
    await expect(world.core.accounts.resendVerification(actor)).rejects.toEqual(problem('too-many-attempts'))
    expect(world.mails).toHaveLength(3)
  })

  test('nothing readable is stored', async () => {
    await signUp('ana')
    const { key } = await world.signIn('ana')
    const stored = JSON.stringify([
      await world.db.select().from(schema.accounts),
      await world.db.select().from(schema.accountTokens),
      await world.db.select().from(schema.sessions),
    ])
    for (const secret of [PASSWORD, tokenFor('ana'), key]) expect(stored).not.toContain(secret)
    expect(stored).toContain('$argon2id$v=19$m=19456,t=2,p=1$')
  })
})

describe('checking a password', () => {
  test('answers a wrong password and an unknown login alike', async () => {
    await world.person('ana')
    const wrong = await check('ana', 'wrong password').catch((error) => error)
    const unknown = await check('nobody', 'wrong password').catch((error) => error)
    expect(wrong).toEqual(problem('wrong-login'))
    expect({ ...unknown, message: unknown.message }).toEqual({ ...wrong, message: wrong.message })
  })

  test('refuses the eleventh attempt even with the right password', async () => {
    await world.person('ana')
    for (let i = 0; i < 10; i++) await expect(check(i % 2 ? 'ana' : ' ANA ', 'wrong')).rejects.toEqual(problem('wrong-login'))
    await expect(check('ana')).rejects.toEqual(problem('too-many-attempts'))
    await check('ana', PASSWORD, '192.0.2.77')
    world.pass({ minutes: 16 })
    await check('ana')
  })

  test('successes do not count, simultaneous failures all do', async () => {
    await world.person('ana')
    expect(await tally(9, () => check('ana'))).toEqual({ ok: 9 })
    for (let i = 0; i < 30; i++) await check('ana')
    expect(await tally(50, () => check('ana', 'wrong'))).toEqual({ 'wrong-login': 10, 'too-many-attempts': 40 })
  })

  test('limits attempts on many accounts from one IP address', async () => {
    const counts = await tally(120, (i) => check(`nobody${i}`))
    expect(counts).toEqual({ 'wrong-login': 100, 'too-many-attempts': 20 })
  })
})

describe('resetting a password', () => {
  test('sets the new one, ends every session and confirms the address', async () => {
    await signUp('ana')
    const { key } = await world.signIn('ana')
    await world.core.accounts.requestReset({ email: 'Ana@example.org', ip: '192.0.2.1' })
    await world.core.settled()
    const { token } = world.lastMail('ana@example.org')
    await expect(world.core.accounts.resetPassword(token, 'short')).rejects.toEqual(problem('invalid', { field: 'password' }))
    await world.core.accounts.resetPassword(token, 'another password')
    expect(await world.core.sessions.read(key, null, '10.9.9.9')).toBeNull()
    await expect(check('ana')).rejects.toEqual(problem('wrong-login'))
    await check('ana@example.org', 'another password')
    await expect(world.core.accounts.resetPassword(token, 'third password')).rejects.toEqual(problem('link-expired'))
  })

  test('answers alike when there is no account, and sends nothing', async () => {
    await world.core.accounts.requestReset({ email: 'nobody@example.org', ip: '192.0.2.1' })
    await world.core.settled()
    expect(world.mails).toEqual([])
  })

  test('links last one hour', async () => {
    await world.person('ana')
    await world.core.accounts.requestReset({ email: 'ana@example.org', ip: '192.0.2.1' })
    await world.core.settled()
    world.pass({ minutes: 61 })
    await expect(world.core.accounts.resetPassword(tokenFor('ana'), 'another password')).rejects.toEqual(problem('link-expired'))
  })
})

describe('changing account details', () => {
  test('a new password ends the other sessions', async () => {
    await world.person('ana')
    const here = await world.signIn('ana')
    const there = await world.signIn('ana')
    await expect(world.core.accounts.changePassword(here.actor, here.sessionId, 'wrong', 'another password'))
      .rejects.toEqual(problem('wrong-password', { field: 'current' }))
    await world.core.accounts.changePassword(here.actor, here.sessionId, PASSWORD, 'another password')
    expect(await world.core.sessions.read(here.key, null, '10.9.9.9')).not.toBeNull()
    expect(await world.core.sessions.read(there.key, null, '10.9.9.9')).toBeNull()
    await check('ana', 'another password')
  })

  test('a new address counts once its link is used, and the old one is told', async () => {
    const ana = await world.person('ana')
    await expect(world.core.accounts.changeEmail(ana, 'wrong', 'new@example.org')).rejects.toEqual(problem('wrong-password', { field: 'current' }))
    await world.core.accounts.changeEmail(ana, PASSWORD, 'New@example.org')
    await check('ana@example.org')
    await world.core.accounts.verifyEmail(world.lastMail('new@example.org').token)
    await check('new@example.org')
    await expect(check('ana@example.org')).rejects.toEqual(problem('wrong-login'))
    expect(world.lastMail('ana@example.org').text).toContain('changed')
  })

  test('someone who mistyped their address can correct it before confirming', async () => {
    await signUp('ana', { email: 'typo@example.org' })
    const { actor } = await world.signIn('ana')
    await world.core.accounts.changeEmail(actor, PASSWORD, 'ana@example.org')
    await world.core.accounts.verifyEmail(tokenFor('ana'))
    expect((await world.signIn('ana')).actor.verified).toBe(true)
    await expect(world.core.accounts.verifyEmail(world.lastMail('typo@example.org').token)).rejects.toEqual(problem('link-expired'))
  })

  test('asking for an address someone else has tells only its owner', async () => {
    const ana = await world.person('ana')
    await world.person('bob')
    await world.core.accounts.changeEmail(ana, PASSWORD, 'bob@example.org')
    expect(world.lastMail('bob@example.org').text).toMatch(/already have an account/)
    expect(tokenFor('bob')).toBe('')
  })
})

test('cleaning up removes what has expired and abandoned accounts, and nothing else', async () => {
  await world.person('ana')
  await signUp('bob')
  await world.core.cleanUp()
  expect(await world.db.select().from(schema.accountTokens)).toHaveLength(1)
  world.pass({ days: 8 })
  await world.core.cleanUp()
  expect((await world.db.select().from(schema.accounts)).map((account) => account.username)).toEqual(['ana'])
  expect(await world.db.select().from(schema.accountTokens)).toEqual([])
  expect(await world.db.select().from(schema.rateLimits)).toEqual([])
  expect(await world.db.select().from(schema.sessions)).toHaveLength(1)
})
