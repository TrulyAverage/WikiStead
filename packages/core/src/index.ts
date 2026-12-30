import { schema } from '@wikistead/db'
import { and, isNull, lte } from 'drizzle-orm'
import { createAccounts, UNCONFIRMED_LIFETIME } from './accounts.ts'
import { type Context, type CoreOptions, later } from './context.ts'
import { createMembers } from './members.ts'
import { createOperator, frontPage } from './operator.ts'
import { describe } from './problem.ts'
import { createSessions } from './sessions.ts'
import { createWikis } from './wikis.ts'

export type { Actor, CoreOptions, Mail } from './context.ts'
export type { Invitation, JoinRequest, Member } from './members.ts'
export { FRONT_PAGE_SIZE } from './operator.ts'
export * from './permissions.ts'
export { describe, Problem } from './problem.ts'
export { safePath, type NewSession, type Session } from './sessions.ts'
export { type Lettering, LETTERINGS, type WikiRef, type WikiSettings, type WikiView } from './wikis.ts'

export type Core = ReturnType<typeof createCore>

/** Everything WikiStead can do. Every function checks for itself whether the person acting may do it. */
export function createCore(options: CoreOptions) {
  const pending = new Set<Promise<unknown>>()
  const context: Context = {
    now: () => new Date(),
    ...options,
    background(work) {
      const tracked = work.catch((error) => console.error('Background work failed:', describe(error))).finally(() => pending.delete(tracked))
      pending.add(tracked)
    },
  }

  return {
    accounts: createAccounts(context),
    sessions: createSessions(context),
    wikis: createWikis(context),
    members: createMembers(context),
    operator: createOperator(context),
    frontPage: () => frontPage(context),

    /** Deletes what has expired. Call this every few minutes. */
    async cleanUp(): Promise<void> {
      const { accounts, accountTokens, handoffs, invitations, rateLimits, sessions } = schema
      const now = context.now()
      await context.db.delete(rateLimits).where(lte(rateLimits.resetsAt, now))
      await context.db.delete(accountTokens).where(lte(accountTokens.expiresAt, now))
      await context.db.delete(handoffs).where(lte(handoffs.expiresAt, now))
      await context.db.delete(invitations).where(lte(invitations.expiresAt, now))
      await context.db.delete(sessions).where(lte(sessions.expiresAt, now))
      await context.db.delete(accounts).where(and(isNull(accounts.emailVerifiedAt), lte(accounts.createdAt, later(context, -UNCONFIRMED_LIFETIME))))
    },

    /** Waits for work that continues after an answer was sent, such as some mails. */
    async settled(): Promise<void> {
      while (pending.size > 0) await Promise.all(pending)
    },
  }
}
