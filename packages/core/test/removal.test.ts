import { schema } from '@wikistead/db'
import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { Actor } from '../src/index.ts'
import { appoint, at, content, createWorld, PASSWORD, problem, type World } from './setup.ts'

let world: World
let ana: Actor
let bea: Actor
let wikiId: string
beforeEach(async () => {
  world = await createWorld()
  ana = await world.person('ana')
  wikiId = (await world.core.wikis.create(ana, { name: 'Skerry', address: 'skerry', preset: 'members' })).id
  bea = await appoint(world, wikiId, await world.person('beatrix'), 'admin')
})
afterEach(() => world.close())

const remove = (actor: Actor, password = PASSWORD) => world.core.accounts.remove(actor, password)

/** Everything in the database as text. */
async function dump(): Promise<string> {
  const tables = await world.db.execute<{ name: string }>(sql`select table_name as name from information_schema.tables where table_schema = 'public'`)
  const parts = await Promise.all(tables.map(({ name }) => world.db.execute<{ row: string }>(sql`select to_jsonb(t)::text as row from ${sql.identifier(name)} t`)))
  return parts.flat().map(({ row }) => row).join('\n')
}

describe('deleting an account', () => {
  test('needs the password', async () => {
    await expect(remove(bea, 'something else')).rejects.toEqual(problem('wrong-password', { field: 'current' }))
    expect((await world.signIn('beatrix')).actor).toMatchObject({ accountId: bea.accountId })
  })

  test('is refused for the only owner of a wiki', async () => {
    await expect(remove(ana)).rejects.toEqual(problem('only-owner', { details: { wikis: [{ address: 'skerry', name: 'Skerry' }] } }))
    expect(await world.core.accounts.onlyOwnerOf(ana)).toEqual([{ address: 'skerry', name: 'Skerry' }])
    await appoint(world, wikiId, bea, 'owner')
    expect(await world.core.accounts.onlyOwnerOf(ana)).toEqual([])
    await remove(ana)
  })

  test('two owners cannot both leave at once', async () => {
    await appoint(world, wikiId, bea, 'owner')
    const results = await Promise.allSettled([remove(ana), remove(bea)])
    expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected'])
  })

  test('leaves the name and address nowhere', async () => {
    await world.core.pages.create(bea, wikiId, at('tides'), content('Noon'))
    await world.core.members.invite(ana, wikiId, 'beatrix@example.org')
    await world.core.members.invite(bea, wikiId, 'someone@example.org')
    await world.core.accounts.changeEmail(bea, PASSWORD, 'beatrix-new@example.org')
    await world.core.accounts.requestReset({ email: 'beatrix@example.org', ip: '10.0.0.9' })
    await world.core.settled()
    expect(await dump()).toContain('beatrix')
    const { key } = await world.signIn('beatrix')
    await remove(bea)
    expect(await dump()).not.toContain('beatrix')
    expect(await world.core.sessions.read(key, null, '10.9.9.9')).toBeNull()
    expect(await world.db.select().from(schema.invitations)).toEqual([])
    expect((await world.core.members.list(ana, wikiId, {})).members).toHaveLength(1)
  })

  test('frees the address but not the name', async () => {
    await remove(bea)
    const signUp = (username: string) => world.core.accounts.signUp({ username, email: 'beatrix@example.org', password: PASSWORD, ip: '10.0.0.7' })
    await expect(signUp('beatrix')).rejects.toEqual(problem('username-taken'))
    await expect(signUp('deleted-abcdefgh')).rejects.toEqual(problem('invalid', { field: 'username' }))
    const { accountId } = await signUp('bea-again')
    expect(await world.core.accounts.verifyEmail(world.lastMail('beatrix@example.org').token)).toEqual({ accountId })
    await expect(world.core.accounts.checkPassword({ login: 'beatrix', password: PASSWORD, ip: '10.0.0.7' })).rejects.toEqual(problem('wrong-login'))
  })

  test('keeps the edits, which still share one author', async () => {
    const id = (await world.core.pages.create(bea, wikiId, at('tides'), content('Noon'))).id
    await world.core.pages.save(bea, id, { ...content('Midnight'), base: 1 })
    const cy = await appoint(world, wikiId, await world.person('cyr'), 'member')
    await world.core.pages.save(cy, id, { ...content('Dawn'), base: 2 })
    await remove(bea)
    await remove(cy)
    world.pass({ days: 8 })
    await world.core.cleanUp()
    const { revisions } = await world.core.history.list(null, id)
    const [third, second, first] = revisions.map(({ author }) => author)
    expect(first).toEqual({ name: 'Deleted account', username: expect.stringMatching(/^deleted-[a-z0-9]{8}$/), deleted: true, imported: false })
    expect(second).toEqual(first)
    expect(third!.username).not.toBe(first!.username)
    const { changes } = await world.core.history.changes(null, wikiId, { person: first!.username })
    expect(changes).toHaveLength(2)
    await expect(world.core.accounts.checkPassword({ login: first!.username, password: PASSWORD, ip: '10.0.0.7' })).rejects.toEqual(problem('wrong-login'))
    expect((await world.core.pages.find(null, wikiId, at('tides')))).toMatchObject({ page: { changedBy: { deleted: true } } })
  })

  test('stops requests that were already under way', async () => {
    await remove(bea)
    await expect(world.core.wikis.create(bea, { name: 'New', address: 'new-one', preset: 'open' })).rejects.toEqual(problem('signed-out'))
    await expect(remove(bea)).rejects.toEqual(problem('signed-out'))
  })

  /** Holds the account the way deleting does, starts `during`, then deletes and lets it go on. */
  async function whileDeleting(during: () => Promise<unknown>): Promise<unknown> {
    let started: Promise<unknown>
    await world.db.transaction(async (tx) => {
      await tx.select().from(schema.accounts).where(eq(schema.accounts.id, bea.accountId)).for('no key update')
      started = during().then(() => 'done', (error) => error.code ?? String(error))
      await new Promise((resolve) => setTimeout(resolve, 150))
      await tx.delete(schema.members).where(eq(schema.members.accountId, bea.accountId))
      await tx.delete(schema.joinRequests).where(eq(schema.joinRequests.accountId, bea.accountId))
      await tx.delete(schema.accountTokens).where(eq(schema.accountTokens.accountId, bea.accountId))
      await tx.update(schema.accounts).set({ username: 'deleted-abcdefgh', email: '', passwordHash: '', emailVerifiedAt: null, deletedAt: new Date() }).where(eq(schema.accounts.id, bea.accountId))
    })
    return started!
  }
  const memberships = () => world.db.select().from(schema.members).where(eq(schema.members.accountId, bea.accountId))

  test('nobody joins a wiki after deletion', async () => {
    const other = (await world.core.wikis.create(ana, { name: 'Open', address: 'open', preset: 'open' })).id
    const asks = (await world.core.wikis.create(ana, { name: 'Asks', address: 'asks', preset: 'members' })).id
    const token = new URL((await world.core.members.invite(ana, other)).url).searchParams.get('token')!
    const results = await whileDeleting(() => Promise.all([
      () => world.core.members.join(bea, other), () => world.core.members.join(bea, asks), () => world.core.members.acceptInvitation(bea, token),
    ].map((run) => run().then(() => 'done', (error) => error.code))).then((codes) => { expect(codes).toEqual(['signed-out', 'signed-out', 'signed-out']) }))
    expect(results).toBe('done')
    expect(await memberships()).toEqual([])
    expect(await world.db.select().from(schema.joinRequests)).toEqual([])
  })

  test('nobody is accepted after deletion', async () => {
    const asks = (await world.core.wikis.create(ana, { name: 'Asks', address: 'asks', preset: 'members' })).id
    await world.core.members.join(bea, asks)
    expect(await whileDeleting(() => world.core.members.answerRequest(ana, asks, bea.accountId, true))).toBe('request-gone')
    expect(await memberships()).toEqual([])
  })

  test('a change of address under way does not bring anything back', async () => {
    expect(await whileDeleting(() => world.core.accounts.changeEmail(bea, PASSWORD, 'fresh@example.org'))).toBe('signed-out')
    expect(await world.db.select().from(schema.accountTokens)).toEqual([])
    expect(await dump()).not.toContain('fresh@example.org')
  })

  test('links used during deletion do nothing', async () => {
    await world.core.accounts.changeEmail(bea, PASSWORD, 'fresh@example.org')
    const { token } = world.lastMail('fresh@example.org')
    expect(await whileDeleting(() => world.core.accounts.verifyEmail(token))).toBe('link-expired')
    const [row] = await world.db.select().from(schema.accounts).where(eq(schema.accounts.id, bea.accountId))
    expect(row).toMatchObject({ email: '', emailVerifiedAt: null, passwordHash: '' })
  })
})
