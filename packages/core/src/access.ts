import { type Queries, schema } from '@wikistead/db'
import { and, eq } from 'drizzle-orm'
import type { Actor } from './context.ts'
import { type Action, can, type MemberRole, type Permissions, type Role } from './permissions.ts'
import { Problem } from './problem.ts'

const { accounts, joinRequests, members, moderationLog, wikis } = schema

export type WikiRow = Omit<typeof wikis.$inferSelect, 'permissions'> & { permissions: Permissions }

export interface Entry {
  wiki: WikiRow
  role: Role
  member: boolean
}

/**
 * Makes sure an account is not deleted before the transaction ends, or throws. Deleting takes the account before any
 * wiki, so this has to come before a wiki is locked.
 */
export async function holdAccount(queries: Queries, accountId: string): Promise<void> {
  const [account] = await queries.select({ deletedAt: accounts.deletedAt }).from(accounts).where(eq(accounts.id, accountId)).for('share')
  if (!account || account.deletedAt) throw signedOut()
}

export const signedOut = () => new Problem('signed-out', 'Sign in to continue.')
export const notAllowed = (message = 'You may not do this.') => new Problem('not-allowed', message)
export const noWiki = () => new Problem('no-wiki', 'There is no wiki at this address.')
export const unverified = () => new Problem('unverified', 'Confirm your email address first. The link is in the mail we sent you.')

export function requireActor(actor: Actor | null): Actor {
  if (!actor) throw signedOut()
  return actor
}

export function requireVerified(actor: Actor | null): Actor {
  if (!requireActor(actor).verified) throw unverified()
  return actor!
}

export function requireOperator(actor: Actor | null): Actor {
  if (!requireActor(actor).operator) throw notAllowed()
  return actor!
}

/**
 * Looks up someone's role on a wiki without checking anything. With `lock`, nobody else can change the wiki's settings,
 * members or roles until the transaction ends. Every such change has to take this lock before it reads roles.
 */
export async function findEntry(queries: Queries, actor: Actor | null, wikiId: string, { lock = false } = {}): Promise<Entry> {
  const query = queries.select().from(wikis).where(eq(wikis.id, wikiId))
  const [wiki] = lock ? await query.for('no key update') : await query
  if (!wiki) throw noWiki()
  const role = actor ? await findRole(queries, wikiId, actor.accountId) : null
  return {
    wiki: wiki as WikiRow,
    role: role ?? (actor?.verified ? 'user' : 'visitor'),
    member: role !== null,
  }
}

export async function findRole(queries: Queries, wikiId: string, accountId: string): Promise<MemberRole | null> {
  const [member] = await queries.select({ role: members.role }).from(members)
    .where(and(eq(members.wikiId, wikiId), eq(members.accountId, accountId)))
  return member?.role ?? null
}

/** Whether someone waits for an answer. A request no longer matters once the wiki lets people in another way. */
export async function hasRequested(queries: Queries, wiki: { id: string; joinPolicy: string }, actor: Actor | null): Promise<boolean> {
  if (!actor || wiki.joinPolicy !== 'request') return false
  const found = await queries.select({ wikiId: joinRequests.wikiId }).from(joinRequests)
    .where(and(eq(joinRequests.wikiId, wiki.id), eq(joinRequests.accountId, actor.accountId)))
  return found.length > 0
}

/** Lets someone act on a wiki, or throws. The error never tells more about a wiki than its visitor may know. */
export async function enter(
  queries: Queries, actor: Actor | null, wikiId: string, action: Action, options: { lock?: boolean; active?: boolean } = {},
): Promise<Entry> {
  const entry = await findEntry(queries, actor, wikiId, options)
  const { wiki, role, member } = entry
  if (wiki.status === 'pending' && (!member || options.active)) throw pending()
  if (!can(role, 'view', wiki.permissions)) {
    throw new Problem('private', 'This wiki is private.', {
      details: { joinPolicy: wiki.joinPolicy, member, requested: !member && await hasRequested(queries, wiki, actor) },
    })
  }
  if (!can(role, action, wiki.permissions)) {
    if (!actor) throw signedOut()
    throw actor.verified ? notAllowed() : unverified()
  }
  return entry
}

export const pending = () => new Problem('wiki-pending', 'This wiki is waiting for approval.')

export async function writeLog(
  queries: Queries, entry: { wikiId: string; actor: Actor; action: string; targetId?: string; details?: Record<string, unknown>; at: Date },
): Promise<void> {
  const { wikiId, actor, action, targetId, details, at } = entry
  await queries.insert(moderationLog).values({ wikiId, actorId: actor.accountId, action, targetId, details, createdAt: at })
}
