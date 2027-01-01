import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTestDatabase, ignoreLimit } from '@wikistead/db/testing'
import { schema } from '@wikistead/db'
import type { ElementNode } from '@wikistead/document'
import { and, eq } from 'drizzle-orm'
import sharp from 'sharp'
import { expect } from 'vitest'
import { openStore } from '../src/file-store.ts'
import type { TransferContext } from '../src/context.ts'
import { countStored, s3ForTests } from './s3.ts'
import { type Actor, type Content, type Core, type CoreOptions, createCore, type Mail, type MemberRole, type Overrides, parsePageName, type Role } from '../src/index.ts'

export const PASSWORD = 'a quiet harbour'

export interface World {
  core: Core
  db: CoreOptions['db']
  /** Where the database is, for threads that open it themselves. */
  databaseUrl: string
  mails: Mail[]
  /** What exporting and restoring need, for calling them without a job. */
  context: TransferContext
  /** How many stored files there are. */
  storedFiles(): Promise<number>
  /** The mail most recently sent to an address, and the token in its link. */
  lastMail(to: string): Mail & { token: string }
  pass(amount: { seconds?: number; minutes?: number; hours?: number; days?: number }): void
  /** Signs up, confirms and returns the person as they would act on their next request. */
  person(username: string, options?: { confirmed?: boolean }): Promise<Actor>
  /** The same person with up-to-date rights. */
  signIn(username: string): Promise<{ key: string; sessionId: string; actor: Actor }>
  close(): Promise<void>
}

/**
 * A core on its own database, with a clock and a mailbox the test controls. With `approval`, new wikis let work by
 * newcomers wait, as they do outside of tests. With `fewWikis`, the limit on new wikis works, too. Files are on S3 if
 * `TEST_FILES` says so.
 */
export async function createWorld({ approval = false, fewWikis = false, ...options }: Partial<CoreOptions> & { approval?: boolean; fewWikis?: boolean } = {}): Promise<World> {
  const database = await createTestDatabase()
  // Most tests are about something else, so work by newcomers does not wait there.
  if (!approval) await database.db.execute('alter table wikis alter column approvals set default 0')
  if (!fewWikis) await ignoreLimit(database.db, 'new-wikis:')
  const mails: Mail[] = []
  const folder = await mkdtemp(join(tmpdir(), 'wikistead-files-'))
  const s3 = process.env.TEST_FILES === 's3' ? await s3ForTests!() : null
  let clock = Date.now()
  let ip = 0

  const files = s3 ?? { kind: 'disk' as const, folder }
  const now = () => new Date(clock)
  const baseUrl = new URL('https://wikistead.example')
  const core = createCore({
    db: database.db,
    mailer: { send: async (mail) => void mails.push(mail) },
    baseUrl,
    singleWiki: false,
    wikiLimit: 5,
    approveWikis: false,
    files,
    uploadLimit: 5_000_000,
    wikiStorage: 50_000_000,
    now,
    ...options,
  })

  const world: World = {
    core,
    db: database.db,
    databaseUrl: database.url,
    mails,
    context: { db: database.db, files: openStore(files), now, baseUrl, singleWiki: false, approveWikis: false, wikiStorage: 50_000_000, ...options as object },
    storedFiles: async () => s3 ? countStored(s3) : (await readdir(folder, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile()).length,
    lastMail(to) {
      const mail = mails.findLast((mail) => mail.to === to)
      if (!mail) throw new Error(`No mail to ${to}`)
      return { ...mail, token: /[?&]token=([\w-]+)/.exec(mail.text)?.[1] ?? '' }
    },
    pass({ seconds = 0, minutes = 0, hours = 0, days = 0 }) {
      clock += (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000
    },
    async person(username, { confirmed = true } = {}) {
      const email = `${username}@example.org`
      await core.accounts.signUp({ username, email, password: PASSWORD, ip: `10.0.${ip >> 8}.${ip++ & 255}` })
      if (confirmed) await core.accounts.verifyEmail(world.lastMail(email).token)
      return (await world.signIn(username)).actor
    },
    async signIn(username) {
      const accountId = await core.accounts.checkPassword({ login: username, password: PASSWORD, ip: '10.9.9.9' })
      const { key } = await core.sessions.start(accountId)
      const session = await core.sessions.read(key, null, '10.9.9.9')
      return { key, sessionId: session!.sessionId, actor: session!.actor }
    },
    async close() {
      await core.settled()
      await core.close()
      await database.close()
      await rm(folder, { recursive: true })
    },
  }
  return world
}

export const problem = (code: string, more: object = {}) => expect.objectContaining({ name: 'Problem', code, ...more })

/** Runs something many times at once and counts the results. Problems count under their code. */
export async function tally(times: number, run: (index: number) => Promise<unknown>): Promise<Record<string, number>> {
  const results = await Promise.allSettled(Array.from({ length: times }, (_, index) => run(index)))
  const counts: Record<string, number> = {}
  for (const result of results) {
    const name = result.status === 'fulfilled' ? 'ok' : (result.reason.code ?? String(result.reason))
    counts[name] = (counts[name] ?? 0) + 1
  }
  return counts
}

/** A page with one paragraph for each text. */
export const content = (texts: string | string[], more: Partial<Content & { summary: string }> = {}): Content & { summary: string } => ({
  title: 'Tides', tags: [], theme: null, summary: '', ...more, document: { version: 1, children: [texts].flat().map(paragraph) },
})
export const paragraph = (text: string): ElementNode => ({ type: 'paragraph', children: [{ type: 'text', text }] })

/** The texts of a page's paragraphs. */
export const textsOf = ({ document }: Pick<Content, 'document'>) => document.children.map((element) => (element.children?.[0] as { text?: string })?.text ?? '')

export const at = (path: string) => parsePageName(path)!

/** Makes someone a member without going through a request. */
export async function appoint(world: World, wikiId: string, actor: Actor, role: MemberRole): Promise<Actor> {
  await world.db.insert(schema.members).values({ wikiId, accountId: actor.accountId, role })
    .onConflictDoUpdate({ target: [schema.members.wikiId, schema.members.accountId], set: { role } })
  return actor
}

/** One person for each role. The visitor is not signed in, and the user is no member. */
export async function cast(world: World, wikiId: string): Promise<Record<Role, Actor | null>> {
  const people: Partial<Record<Role, Actor | null>> = { visitor: null, user: await world.person('user1') }
  for (const role of ['member', 'trusted', 'moderator', 'admin', 'owner'] as const) people[role] = await appoint(world, wikiId, await world.person(`${role}1`), role)
  return people as Record<Role, Actor | null>
}

/** Sets overrides directly, without checking who may do it. */
export async function override(world: World, wikiId: string, on: { page?: string; category?: string }, overrides: Overrides): Promise<void> {
  if (on.page) await world.db.update(schema.pages).set({ overrides }).where(and(eq(schema.pages.wikiId, wikiId), eq(schema.pages.id, on.page)))
  if (on.category) {
    await world.db.insert(schema.categories).values({ wikiId, name: on.category, overrides })
      .onConflictDoUpdate({ target: [schema.categories.wikiId, schema.categories.name], set: { overrides } })
  }
}

/** A small image. */
export const picture = ({ width = 8 } = {}): Promise<Buffer> => sharp({ create: { width, height: 8, channels: 3, background: 'teal' } }).png().toBuffer()
