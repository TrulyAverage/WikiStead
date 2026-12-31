import { schema } from '@wikistead/db'
import { aliasedTable, and, desc, eq, gt, isNull, ne, or, sql } from 'drizzle-orm'
import { type Actor, type Context, DAY, later, SECOND } from './context.ts'
import { noteAddress } from './addresses.ts'
import { Problem } from './problem.ts'
import { createToken, hashToken } from './tokens.ts'

const { accounts, handoffs, sessions, wikis } = schema

const LIFETIME = 30 * DAY
const RENEW_BELOW = 15 * DAY
const HANDOFF_LIFETIME = 60 * SECOND
const TOKEN = /^[\w-]{43}$/

export interface Session {
  sessionId: string
  actor: Actor
  expiresAt: Date
  /** Whether the end was just moved, so that the cookie has to be sent again. */
  renewed: boolean
}

export interface NewSession {
  key: string
  expiresAt: Date
}

const linkExpired = () => new Problem('link-expired', 'Signing in took too long. Try again.')

export function createSessions(context: Context) {
  const { db } = context

  return {
    /** Starts a session on the main domain. Check the password first. */
    async start(accountId: string): Promise<NewSession> {
      const key = createToken()
      const expiresAt = later(context, LIFETIME)
      await db.insert(sessions).values({ accountId, hash: hashToken(key), expiresAt, createdAt: context.now() })
      return { key, expiresAt }
    },

    /** Finds who a key belongs to. A key works only for its own wiki, or, with `null`, only for the main domain. `ip` is where the request came from. */
    async read(key: string, wikiId: string | null, ip: string): Promise<Session | null> {
      if (!TOKEN.test(key)) return null
      const root = aliasedTable(sessions, 'root')
      const [found] = await db
        .select({ sessionId: sessions.id, rootId: root.id, expiresAt: root.expiresAt, account: accounts })
        .from(sessions)
        // The main session decides how long a wiki's session lasts.
        .innerJoin(root, eq(root.id, sql`coalesce(${sessions.parentId}, ${sessions.id})`))
        .innerJoin(accounts, eq(accounts.id, sessions.accountId))
        .where(and(
          eq(sessions.hash, hashToken(key)), isNull(accounts.deletedAt), isNull(accounts.suspendedAt),
          wikiId === null ? isNull(sessions.wikiId) : eq(sessions.wikiId, wikiId),
          gt(root.expiresAt, context.now()),
        ))
      if (!found) return null

      let { expiresAt } = found
      const renewed = expiresAt < later(context, RENEW_BELOW)
      if (renewed) {
        expiresAt = later(context, LIFETIME)
        await db.update(sessions).set({ expiresAt }).where(or(eq(sessions.id, found.rootId), eq(sessions.parentId, found.rootId)))
      }
      const { account } = found
      await noteAddress(context, account.id, ip)
      return {
        sessionId: found.sessionId,
        actor: { accountId: account.id, username: account.username, verified: account.emailVerifiedAt !== null, operator: account.isOperator },
        expiresAt,
        renewed,
      }
    },

    /** Signs out of the main domain and every wiki, whichever of them the session belongs to. */
    async end(sessionId: string): Promise<void> {
      const [session] = await db.select().from(sessions).where(eq(sessions.id, sessionId))
      if (session) await db.delete(sessions).where(eq(sessions.id, session.parentId ?? session.id))
    },

    /** The places an account is signed in, newest first. Sessions on wikis are part of the main one. */
    async list(actor: Actor): Promise<{ id: string; createdAt: Date }[]> {
      return db.select({ id: sessions.id, createdAt: sessions.createdAt }).from(sessions)
        .where(and(eq(sessions.accountId, actor.accountId), isNull(sessions.parentId), gt(sessions.expiresAt, context.now())))
        .orderBy(desc(sessions.createdAt))
    },

    async endOthers(actor: Actor, sessionId: string): Promise<void> {
      await db.delete(sessions).where(otherSessions(actor.accountId, sessionId))
    },

    /**
     * Creates a code that lets one wiki start its own session. `state` is a secret the wiki gave to this browser. It
     * proves later that the browser which finishes signing in is the one that started.
     */
    async createHandoff(input: { sessionId: string; address: string; state: string; returnTo: string }): Promise<string> {
      if (!TOKEN.test(input.state)) throw linkExpired()
      const [session] = await db.select().from(sessions).where(and(eq(sessions.id, input.sessionId), isNull(sessions.parentId)))
      if (!session) throw new Problem('signed-out', 'Sign in again to continue.')
      const [wiki] = await db.select({ id: wikis.id }).from(wikis).where(eq(wikis.address, input.address.replaceAll('\0', '')))
      if (!wiki) throw new Problem('no-wiki', 'There is no wiki at this address.')
      const code = createToken()
      await db.insert(handoffs).values({
        sessionId: session.id, wikiId: wiki.id, codeHash: hashToken(code), stateHash: hashToken(input.state),
        returnTo: safePath(input.returnTo), expiresAt: later(context, HANDOFF_LIFETIME),
      })
      return code
    },

    async redeemHandoff(input: { code: string; state: string; wikiId: string }): Promise<NewSession & { returnTo: string }> {
      const key = createToken()
      return db.transaction(async (tx) => {
        const [handoff] = await tx.delete(handoffs).where(and(
          eq(handoffs.codeHash, hashToken(input.code)),
          eq(handoffs.stateHash, hashToken(input.state)),
          eq(handoffs.wikiId, input.wikiId),
          gt(handoffs.expiresAt, context.now()),
        )).returning()
        if (!handoff) throw linkExpired()
        // Locked, so that signing out at this moment cannot leave the new session behind.
        const [parent] = await tx.select().from(sessions).where(eq(sessions.id, handoff.sessionId)).for('update')
        if (!parent) throw linkExpired()
        await tx.insert(sessions).values({
          accountId: parent.accountId, parentId: parent.id, wikiId: handoff.wikiId, hash: hashToken(key),
          expiresAt: parent.expiresAt, createdAt: context.now(),
        })
        return { key, expiresAt: parent.expiresAt, returnTo: handoff.returnTo }
      })
    },
  }
}

/** Every session of an account except a main one and those it started on wikis. */
export const otherSessions = (accountId: string, sessionId: string) =>
  and(eq(sessions.accountId, accountId), ne(sessions.id, sessionId), or(isNull(sessions.parentId), ne(sessions.parentId, sessionId)))

/** Returns a path on the same host, or `/` for anything that could lead elsewhere. */
export function safePath(path: string): string {
  return path.length <= 2000 && /^\/(?![/\\])/.test(path) && !/[\0-\x1f\x7f\\]/.test(path) ? path : '/'
}
