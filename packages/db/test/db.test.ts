import { randomUUID } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { migrate, schema } from '../src/index.ts'
import { createTestDatabase, type TestDatabase } from '../src/testing.ts'

let one: TestDatabase
let two: TestDatabase

beforeAll(async () => {
  [one, two] = await Promise.all([createTestDatabase(), createTestDatabase()])
})
afterAll(async () => {
  await Promise.all([one?.close(), two?.close()])
})

const account = (username: string) => ({ username, email: `${username}@example.org`, passwordHash: 'x' })
const session = (accountId: string, parentId?: string) => ({
  accountId, parentId, hash: randomUUID(), expiresAt: new Date(Date.now() + 1000),
})

/** The driver's error sits behind the query builder's. */
const violates = (constraint: string) => expect.objectContaining({ cause: expect.objectContaining({ constraint_name: constraint }) })

describe('database', () => {
  test('migrating again changes nothing', async () => {
    const count = () => one.db.execute(sql`select count(*)::int as count from drizzle.__drizzle_migrations`)
    const before = await count()
    await migrate(one.db)
    expect(await count()).toEqual(before)
  })

  test('test databases do not share rows', async () => {
    await one.db.insert(schema.accounts).values(account('ana'))
    expect(await two.db.select().from(schema.accounts)).toEqual([])
  })

  test('names used for signing in must be lowercase', async () => {
    await expect(two.db.insert(schema.accounts).values({ ...account('ana'), username: 'Ana' })).rejects.toEqual(violates('accounts_username_lowercase'))
    await expect(two.db.insert(schema.accounts).values({ ...account('ana'), email: 'Ana@example.org' }))
      .rejects.toEqual(violates('accounts_email_lowercase'))
  })

  test('deleting a session deletes the sessions made from it', async () => {
    const [owner] = await two.db.insert(schema.accounts).values(account('bo')).returning()
    const [parent] = await two.db.insert(schema.sessions).values(session(owner!.id)).returning()
    await two.db.insert(schema.sessions).values(session(owner!.id, parent!.id))
    await two.db.delete(schema.sessions).where(eq(schema.sessions.id, parent!.id))
    expect(await two.db.select().from(schema.sessions)).toEqual([])
  })

  test('two pages can share an address only if one is deleted, and they go with their wiki', async () => {
    const [author] = await two.db.insert(schema.accounts).values(account('cy')).returning()
    const [wiki] = await two.db.insert(schema.wikis)
      .values({ address: 'skerry', name: 'Skerry', joinPolicy: 'request', permissions: {}, status: 'active' }).returning()
    const add = async (deletedAt: Date | null) => {
      const place = { wikiId: wiki!.id, category: '', name: 'tides' }
      const contentId = randomUUID()
      const [page] = await two.db.insert(schema.pages).values({ ...place, contentId, revision: 1, deletedAt }).returning()
      await two.db.insert(schema.pageContents).values({ id: contentId, pageId: page!.id, title: 'Tides', tags: [], license: 'cc-by-sa-4.0', document: { version: 1, children: [] } })
      await two.db.insert(schema.revisions).values({ ...place, pageId: page!.id, number: 1, kind: 'create', contentId, authorId: author!.id, summary: '' })
    }
    await add(new Date())
    await add(null)
    await expect(add(null)).rejects.toEqual(violates('pages_address'))
    await add(new Date())

    await two.db.delete(schema.wikis).where(eq(schema.wikis.id, wiki!.id))
    for (const table of [schema.pages, schema.pageContents, schema.revisions]) expect(await two.db.select().from(table)).toEqual([])
  })
})
