import { createTestDatabase } from '@wikistead/db/testing'
import { expect } from 'vitest'
import { type Actor, type Core, type CoreOptions, createCore, type Mail } from '../src/index.ts'

export const PASSWORD = 'a quiet harbour'

export interface World {
  core: Core
  db: CoreOptions['db']
  mails: Mail[]
  /** The mail most recently sent to an address, and the token in its link. */
  lastMail(to: string): Mail & { token: string }
  pass(amount: { seconds?: number; minutes?: number; hours?: number; days?: number }): void
  /** Signs up, confirms and returns the person as they would act on their next request. */
  person(username: string, options?: { confirmed?: boolean }): Promise<Actor>
  /** The same person with up-to-date rights. */
  signIn(username: string): Promise<{ key: string; sessionId: string; actor: Actor }>
  close(): Promise<void>
}

/** A core on its own database, with a clock and a mailbox the test controls. */
export async function createWorld(options: Partial<CoreOptions> = {}): Promise<World> {
  const database = await createTestDatabase()
  const mails: Mail[] = []
  let clock = Date.now()
  let ip = 0

  const core = createCore({
    db: database.db,
    mailer: { send: async (mail) => void mails.push(mail) },
    baseUrl: new URL('https://wikistead.example'),
    singleWiki: false,
    wikiLimit: 5,
    approveWikis: false,
    now: () => new Date(clock),
    ...options,
  })

  const world: World = {
    core,
    db: database.db,
    mails,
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
      const session = await core.sessions.read(key, null)
      return { key, sessionId: session!.sessionId, actor: session!.actor }
    },
    async close() {
      await core.settled()
      await database.close()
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
