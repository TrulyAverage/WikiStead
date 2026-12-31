import { schema } from '@wikistead/db'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { createWorld, PASSWORD, problem, tally, type World } from './setup.ts'

let world: World
beforeEach(async () => { world = await createWorld() })
afterEach(() => world.close())

const STATE = 's'.repeat(43)

async function addWiki(address: string): Promise<string> {
  const [wiki] = await world.db.insert(schema.wikis)
    .values({ address, name: address, joinPolicy: 'request', permissions: {}, status: 'active' }).returning()
  return wiki!.id
}
const handOff = (sessionId: string, address: string, returnTo = '/guide') =>
  world.core.sessions.createHandoff({ sessionId, address, state: STATE, returnTo })
const redeem = (code: string, wikiId: string, state = STATE) => world.core.sessions.redeemHandoff({ code, state, wikiId })

describe('sessions', () => {
  test('last 30 days, longer when used', async () => {
    await world.person('ana')
    const { key } = await world.signIn('ana')
    world.pass({ days: 14 })
    expect((await world.core.sessions.read(key, null, '10.9.9.9'))?.renewed).toBe(false)
    world.pass({ days: 2 })
    expect((await world.core.sessions.read(key, null, '10.9.9.9'))?.renewed).toBe(true)
    world.pass({ days: 29 })
    expect(await world.core.sessions.read(key, null, '10.9.9.9')).not.toBeNull()
    world.pass({ days: 31 })
    expect(await world.core.sessions.read(key, null, '10.9.9.9')).toBeNull()
  })

  test('invented keys give nobody', async () => {
    for (const key of ['', 'x', 'x'.repeat(5000), '\0']) expect(await world.core.sessions.read(key, null, '10.9.9.9')).toBeNull()
  })

  test('are listed and can be ended', async () => {
    await world.person('ana')
    const here = await world.signIn('ana')
    const there = await world.signIn('ana')
    expect(await world.core.sessions.list(here.actor)).toHaveLength(3)
    await world.core.sessions.endOthers(here.actor, here.sessionId)
    expect(await world.core.sessions.list(here.actor)).toEqual([expect.objectContaining({ id: here.sessionId })])
    expect(await world.core.sessions.read(there.key, null, '10.9.9.9')).toBeNull()
    await world.core.sessions.end(here.sessionId)
    expect(await world.core.sessions.read(here.key, null, '10.9.9.9')).toBeNull()
  })
})

describe('handing a session to a wiki', () => {
  test('gives a session for that wiki only', async () => {
    const [skerry, locks] = [await addWiki('skerry'), await addWiki('locks')]
    await world.person('ana')
    const main = await world.signIn('ana')
    const session = await redeem(await handOff(main.sessionId, 'skerry'), skerry)
    expect(session.returnTo).toBe('/guide')
    expect((await world.core.sessions.read(session.key, skerry, '10.9.9.9'))?.actor.username).toBe('ana')
    expect(await world.core.sessions.read(session.key, locks, '10.9.9.9')).toBeNull()
    expect(await world.core.sessions.read(session.key, null, '10.9.9.9')).toBeNull()
    expect(await world.core.sessions.read(main.key, skerry, '10.9.9.9')).toBeNull()
    expect(await world.core.sessions.list(main.actor)).toHaveLength(2)
  })

  test('codes work once, briefly, and only where they belong', async () => {
    const [skerry, locks] = [await addWiki('skerry'), await addWiki('locks')]
    await world.person('ana')
    const { sessionId } = await world.signIn('ana')
    const expired = problem('link-expired')
    const code = await handOff(sessionId, 'skerry')
    await expect(redeem(code, locks)).rejects.toEqual(expired)
    await expect(redeem(code, skerry, 't'.repeat(43))).rejects.toEqual(expired)
    await expect(redeem('invented', skerry)).rejects.toEqual(expired)
    expect(await tally(10, () => redeem(code, skerry))).toEqual({ ok: 1, 'link-expired': 9 })
    const late = await handOff(sessionId, 'skerry')
    world.pass({ seconds: 61 })
    await expect(redeem(late, skerry)).rejects.toEqual(expired)
    await expect(handOff(sessionId, 'nowhere')).rejects.toEqual(problem('no-wiki'))
    await expect(world.core.sessions.createHandoff({ sessionId, address: 'skerry', state: 'short', returnTo: '/' })).rejects.toEqual(problem('link-expired'))
  })

  test('a wiki session cannot create further ones', async () => {
    const skerry = await addWiki('skerry')
    await world.person('ana')
    const { key } = await redeem(await handOff((await world.signIn('ana')).sessionId, 'skerry'), skerry)
    const { sessionId } = (await world.core.sessions.read(key, skerry, '10.9.9.9'))!
    await expect(handOff(sessionId, 'skerry')).rejects.toEqual(problem('signed-out'))
  })

  test('ends together with the main session, from either side', async () => {
    const skerry = await addWiki('skerry')
    await world.person('ana')
    for (const side of ['main', 'wiki', 'reset'] as const) {
      const main = await world.signIn('ana')
      const { key } = await redeem(await handOff(main.sessionId, 'skerry'), skerry)
      const wiki = (await world.core.sessions.read(key, skerry, '10.9.9.9'))!
      if (side === 'main') await world.core.sessions.end(main.sessionId)
      if (side === 'wiki') await world.core.sessions.end(wiki.sessionId)
      if (side === 'reset') {
        await world.core.accounts.requestReset({ email: 'ana@example.org', ip: '192.0.2.1' })
        await world.core.settled()
        await world.core.accounts.resetPassword(world.lastMail('ana@example.org').token, PASSWORD)
      }
      expect(await world.core.sessions.read(main.key, null, '10.9.9.9'), side).toBeNull()
      expect(await world.core.sessions.read(key, skerry, '10.9.9.9'), side).toBeNull()
    }
  })

  test('using only the wiki keeps both alive, and neither outlives the other', async () => {
    const skerry = await addWiki('skerry')
    await world.person('ana')
    const main = await world.signIn('ana')
    world.pass({ days: 10 })
    const { key } = await redeem(await handOff(main.sessionId, 'skerry'), skerry)
    world.pass({ days: 10 })
    expect((await world.core.sessions.read(key, skerry, '10.9.9.9'))?.renewed).toBe(true)
    world.pass({ days: 25 })
    expect(await world.core.sessions.read(main.key, null, '10.9.9.9')).not.toBeNull()
    world.pass({ days: 31 })
    expect(await world.core.sessions.read(key, skerry, '10.9.9.9')).toBeNull()
  })

  test('only returns to addresses on the same wiki', async () => {
    const skerry = await addWiki('skerry')
    await world.person('ana')
    const { sessionId } = await world.signIn('ana')
    const targets: Record<string, string> = {
      '/guide:first?x=1#y': '/guide:first?x=1#y', '/': '/', '/概要': '/概要',
      '//evil.example': '/', '/\\evil.example': '/', 'https://evil.example': '/', 'evil': '/', '': '/',
      '/a\r\nSet-Cookie: x=1': '/', '/\t/evil.example': '/', '/%0d%0aSet-Cookie': '/%0d%0aSet-Cookie', ['/' + 'a'.repeat(3000)]: '/',
    }
    for (const [given, expected] of Object.entries(targets)) {
      expect((await redeem(await handOff(sessionId, 'skerry', given), skerry)).returnTo, given).toBe(expected)
    }
  })
})
