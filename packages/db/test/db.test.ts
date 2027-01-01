import { randomUUID } from 'node:crypto'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

  test('one person has one waiting change of each kind for a page, an address or an image', async () => {
    const { wiki, author, page } = await place('waiting')
    const change = { wikiId: wiki.id, authorId: author.id }
    const add = async (more: object) => (await one.db.insert(schema.waitingChanges).values({ ...change, kind: 'edit', ...more }).returning())[0]!
    for (const [constraint, row] of [
      ['waiting_page', { kind: 'edit', pageId: page.id }], ['waiting_page', { kind: 'rename', pageId: page.id }],
      ['waiting_address', { kind: 'create', name: 'reef' }],
    ] as const) {
      const first = await add(row)
      await expect(add(row)).rejects.toEqual(violates(constraint))
      await one.db.update(schema.waitingChanges).set({ status: 'declined' }).where(eq(schema.waitingChanges.id, first.id))
      await add(row)
    }
    await add({ kind: 'upload', name: 'reef.png' })
    await expect(add({ kind: 'replace', name: 'reef.png' })).rejects.toEqual(violates('waiting_image'))
  })

  test('everything for moderation goes with its wiki', async () => {
    const { wiki, author, page, file } = await place('gone')
    const [revert] = await one.db.insert(schema.reverts).values({ wikiId: wiki.id, targetId: author.id, actorId: author.id, until: new Date() }).returning()
    const [change] = await one.db.insert(schema.waitingChanges).values({ wikiId: wiki.id, authorId: author.id, kind: 'edit', pageId: page.id, revertId: revert!.id }).returning()
    for (const item of [{ pageId: page.id }, { fileId: file.id }, { changeId: change!.id }]) await one.db.insert(schema.revertItems).values({ revertId: revert!.id, result: 'reverted', ...item })
    await one.db.update(schema.revisions).set({ revertId: revert!.id, approvedBy: author.id }).where(eq(schema.revisions.pageId, page.id))
    await one.db.insert(schema.reports).values({ wikiId: wiki.id, toOperator: false, pageId: page.id, text: 'x' })
    await one.db.insert(schema.blocks).values({ wikiId: wiki.id, accountId: author.id, reason: 'x', blockedBy: author.id })
    await one.db.insert(schema.pageWords).values({ pageId: page.id, contentId: page.contentId, words: `'reef':1A` })
    await one.db.delete(schema.wikis).where(eq(schema.wikis.id, wiki.id))
    const { reverts, waitingChanges, revertItems, reports, blocks } = schema
    for (const table of [reverts, waitingChanges, reports, blocks]) expect(await one.db.select().from(table).where(eq(table.wikiId, wiki.id))).toEqual([])
    expect(await one.db.select().from(revertItems)).toEqual([])
    expect(await one.db.select().from(schema.pageWords)).toEqual([])
  })

  test('an imported author can never sign in, and a wiki has one export or restore at a time', async () => {
    const { wiki } = await place('imports')
    const author = { username: 'imported-1a2b3c4d', email: '', passwordHash: '', deletedAt: new Date(), importedInto: wiki.id, importedName: 'ana' }
    for (const wrong of [{ deletedAt: null }, { email: 'ana@example.org' }, { passwordHash: 'x' }, { isOperator: true }, { emailVerifiedAt: new Date() }]) {
      await expect(one.db.insert(schema.accounts).values({ ...author, ...wrong })).rejects.toEqual(violates('accounts_imported'))
    }
    await one.db.insert(schema.accounts).values(author)
    const transfer = { kind: 'export' as const, wikiId: wiki.id, address: 'imports', name: 'Imports' }
    await one.db.insert(schema.transfers).values({ ...transfer, status: 'ready' })
    await one.db.insert(schema.transfers).values(transfer)
    await expect(one.db.insert(schema.transfers).values({ ...transfer, status: 'running' })).rejects.toEqual(violates('transfers_one_at_a_time'))
  })

  test('imported authors and everything that names them go with their wiki', async () => {
    const { wiki, page, file, author: live } = await place('moved')
    const [author] = await one.db.insert(schema.accounts).values({ username: 'imported-00000001', email: '', passwordHash: '', deletedAt: new Date(), importedInto: wiki.id, importedName: 'ana' }).returning()
    const more = { wikiId: wiki.id, authorId: author!.id, number: 2 }
    await one.db.insert(schema.revisions).values({ ...more, pageId: page.id, kind: 'edit', contentId: page.contentId, category: '', name: 'tides', summary: '', approvedBy: author!.id })
    await one.db.insert(schema.fileVersions).values({ ...more, fileId: file.id, kind: 'replace', path: 'x', type: 'png', width: 1, height: 1, bytes: 1, storedBytes: 1, approvedBy: author!.id })
    await one.db.insert(schema.moderationLog).values({ wikiId: wiki.id, actorId: author!.id, targetId: author!.id, action: 'blocked' })
    await one.db.insert(schema.transfers).values({ kind: 'export', wikiId: wiki.id, address: 'moved', name: 'Moved' })
    await one.db.delete(schema.wikis).where(eq(schema.wikis.id, wiki.id))
    const { revisions, fileVersions, moderationLog, transfers } = schema
    for (const table of [revisions, fileVersions, moderationLog, transfers]) expect(await one.db.select().from(table).where(eq(table.wikiId, wiki.id))).toEqual([])
    const left = (await one.db.select({ id: schema.accounts.id }).from(schema.accounts)).map(({ id }) => id)
    expect(left).toContain(live.id)
    expect(left).not.toContain(author!.id)
  })

  /** A wiki with an author, a page and an image. */
  async function place(name: string) {
    const [author] = await one.db.insert(schema.accounts).values(account(name)).returning()
    const [wiki] = await one.db.insert(schema.wikis).values({ address: name, name, joinPolicy: 'request', permissions: {}, status: 'active' }).returning()
    const contentId = randomUUID()
    const [page] = await one.db.insert(schema.pages).values({ wikiId: wiki!.id, category: '', name: 'tides', contentId, revision: 1 }).returning()
    await one.db.insert(schema.pageContents).values({ id: contentId, pageId: page!.id, title: 'Tides', tags: [], license: 'cc-by-sa-4.0', document: { version: 1, children: [] } })
    await one.db.insert(schema.revisions).values({ wikiId: wiki!.id, pageId: page!.id, number: 1, kind: 'create', contentId, category: '', name: 'tides', authorId: author!.id, summary: '' })
    const [file] = await one.db.insert(schema.files).values({ wikiId: wiki!.id, name: 'reef.png', description: '', version: 1 }).returning()
    return { author: author!, wiki: wiki!, page: page!, file: file! }
  }

  test('older databases learn which versions are deleted and how images were described', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'wikistead-migrations-'))
    const old = await createTestDatabase({ bare: true })
    try {
      await cp(join(import.meta.dirname, '../migrations'), folder, { recursive: true })
      const journal = join(folder, 'meta/_journal.json')
      const all = JSON.parse(await readFile(journal, 'utf8'))
      await writeFile(journal, JSON.stringify({ ...all, entries: all.entries.slice(0, 5) }))
      await migrate(old.db, folder)
      await old.db.execute(sql.raw(`
        insert into accounts (id, username, email, password_hash) values ('${ID(1)}', 'ana', 'ana@example.org', 'x');
        insert into wikis (id, address, name, join_policy, permissions, status) values ('${ID(2)}', 'old', 'Old', 'request', '{}', 'active');
        insert into pages (id, wiki_id, category, name, content_id, revision, deleted_at) values ('${ID(3)}', '${ID(2)}', '', 'tides', '${ID(4)}', 2, now());
        insert into page_contents (id, page_id, title, tags, document, license) values ('${ID(4)}', '${ID(3)}', 'Tides', '{}', '{}', 'cc-by-sa-4.0');
        insert into revisions (wiki_id, page_id, number, kind, content_id, category, name, author_id, summary) values
          ('${ID(2)}', '${ID(3)}', 1, 'create', '${ID(4)}', '', 'tides', '${ID(1)}', ''), ('${ID(2)}', '${ID(3)}', 2, 'delete', '${ID(4)}', '', 'tides', '${ID(1)}', '');
        insert into files (id, wiki_id, name, description, version, deleted_at) values ('${ID(5)}', '${ID(2)}', 'reef.png', 'A reef', 2, now());
        insert into file_versions (wiki_id, file_id, number, kind, author_id, path, type, width, height, bytes, stored_bytes) values
          ('${ID(2)}', '${ID(5)}', 1, 'upload', '${ID(1)}', 'x', 'png', 1, 1, 1, 1), ('${ID(2)}', '${ID(5)}', 2, 'delete', '${ID(1)}', 'x', 'png', 1, 1, 1, 0);
      `))
      await migrate(old.db)
      expect(await old.db.select({ deleted: schema.revisions.deleted }).from(schema.revisions).orderBy(schema.revisions.number)).toEqual([{ deleted: false }, { deleted: true }])
      expect(await old.db.select({ deleted: schema.fileVersions.deleted, description: schema.fileVersions.description }).from(schema.fileVersions).orderBy(schema.fileVersions.number))
        .toEqual([{ deleted: false, description: 'A reef' }, { deleted: true, description: 'A reef' }])
      const themes = await old.db.select({ wiki: schema.wikis.id, name: schema.themes.name, number: schema.themeVersions.number, values: schema.themeVersions.values }).from(schema.wikis)
        .innerJoin(schema.themes, eq(schema.themes.id, schema.wikis.themeId)).innerJoin(schema.themeVersions, eq(schema.themeVersions.id, schema.themes.versionId))
      expect(themes).toEqual([{ wiki: ID(2), name: 'Standard', number: 1, values: {} }])
      expect((await old.db.select({ approvals: schema.wikis.approvals }).from(schema.wikis))).toEqual([{ approvals: 3 }])
    } finally {
      await old.close()
      await rm(folder, { recursive: true })
    }
  })
})

const ID = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`
