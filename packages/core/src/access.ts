import { type Queries, schema } from '@wikistead/db'
import { and, eq, gt, isNull, or, type SQL, sql } from 'drizzle-orm'
import type { Actor } from './context.ts'
import type { LogAction } from './log-actions.ts'
import { type Action, can, type MemberRole, type Permissions, type Role, ROLES } from './permissions.ts'
import { Problem } from './problem.ts'

const { accounts, blocks, joinRequests, members, moderationLog, wikis } = schema

export type WikiRow = Omit<typeof wikis.$inferSelect, 'permissions'> & { permissions: Permissions }

export interface Entry {
  wiki: WikiRow
  /** What the person may do. Someone who is blocked has the rights of a visitor. */
  role: Role
  /** Whether they have joined, blocked or not. */
  member: boolean
  block: Block | null
}

export interface Block {
  reason: string
  until: Date | null
}

/** A block without an end, or whose end is still to come. */
export const blockIsOn: SQL = or(isNull(blocks.expiresAt), gt(blocks.expiresAt, sql`now()`))!

const DAY_NAME = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' })
export const blocked = ({ reason, until }: Block) =>
  new Problem('blocked', `You are blocked on this wiki${until ? ` until ${DAY_NAME.format(until)}` : ''}. Reason: ${reason}`, { details: { reason, until } })
const suspended = ({ wiki, member }: Pick<Entry, 'wiki' | 'member'>) =>
  new Problem('wiki-suspended', 'This wiki is suspended.', { details: { reason: member ? wiki.suspendedReason : null } })

const deleted = ({ wiki, member }: Pick<Entry, 'wiki' | 'member'>) =>
  new Problem('wiki-deleted', 'This wiki was deleted.', { details: member ? { until: wiki.deleteAt, reason: wiki.deletedReason } : {} })
const restoring = () => new Problem('wiki-restoring', 'This wiki is still being restored. Come back in a few minutes.')

/** Whether nobody may see anything of a wiki in this state, its members included. */
export const isClosed = (status: WikiRow['status']): boolean => status !== 'active' && status !== 'pending'

/** Refuses everyone who may not come in, whatever their role would allow. */
export function requireOpen(entry: Pick<Entry, 'wiki' | 'member'>, { active = false } = {}): void {
  if (entry.wiki.status === 'suspended') throw suspended(entry)
  if (entry.wiki.status === 'deleted') throw deleted(entry)
  if (entry.wiki.status === 'restoring') throw restoring()
  if (entry.wiki.status === 'pending' && (!entry.member || active)) throw pending()
}
export const isOpen = ({ wiki, member }: Pick<Entry, 'wiki' | 'member'>) => wiki.status === 'active' || (wiki.status === 'pending' && member)

/** Throws the reason why someone may not do something they know about. */
export function refuse(actor: Actor | null, { block }: Pick<Entry, 'block'>): never {
  if (block) throw blocked(block)
  if (!actor) throw signedOut()
  throw actor.verified ? notAllowed() : unverified()
}

/** Whether someone may block a person or revert their work. */
export const mayModerate = (own: Role, target: Role): boolean => own === 'owner' || ROLES.indexOf(target) < ROLES.indexOf(own)

/**
 * Keeps changes by a person and judgments about them apart, until the transaction ends. Many changes can run at once. A
 * judgment waits for those that run. A new one is refused meanwhile, because someone who sends many at once would
 * otherwise take up every connection to the database until it is over. Except for accounts, take this before any other lock.
 */
export async function holdPerson(tx: Queries, wikiId: string, accountId: string, mode: 'change' | 'judge'): Promise<void> {
  const key = sql`hashtextextended(${`${wikiId} ${accountId}`}, 0)`
  if (mode === 'judge') await tx.execute(sql`select pg_advisory_xact_lock(${key})`)
  else {
    const [held] = await tx.execute<{ free: boolean }>(sql`select pg_try_advisory_xact_lock_shared(${key}) as free`)
    if (!held!.free) throw new Problem('busy', 'A moderator is working on this right now. Try again in a moment.')
  }
}

/**
 * Makes sure an account is neither deleted nor suspended before the transaction ends, or throws. Deleting takes the account before any
 * wiki, so this has to come before a wiki is locked.
 */
export async function holdAccount(queries: Queries, accountId: string): Promise<void> {
  const [account] = await queries.select({ deletedAt: accounts.deletedAt, suspendedAt: accounts.suspendedAt }).from(accounts).where(eq(accounts.id, accountId)).for('share')
  if (!account || account.deletedAt || account.suspendedAt) throw signedOut()
}

export const accountSuspended = (reason: string | null) => new Problem('account-suspended', `This account is suspended. Reason: ${reason ?? ''}`)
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
  const [found] = actor
    ? await queries.select({ suspendedAt: accounts.suspendedAt, suspendedReason: accounts.suspendedReason, block: { reason: blocks.reason, until: blocks.expiresAt } }).from(accounts)
      .leftJoin(blocks, and(eq(blocks.wikiId, wikiId), eq(blocks.accountId, accounts.id), blockIsOn)).where(eq(accounts.id, actor.accountId))
    : []
  // Their sessions are over. This stops what was under way.
  if (found?.suspendedAt) throw accountSuspended(found.suspendedReason)
  const block = found?.block
  return {
    wiki: wiki as WikiRow,
    role: block ? 'visitor' : role ?? (actor?.verified ? 'user' : 'visitor'),
    member: role !== null,
    block: block ?? null,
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
  requireOpen(entry, options)
  if (!can(role, 'view', wiki.permissions)) {
    if (entry.block) throw blocked(entry.block)
    throw new Problem('private', 'This wiki is private.', {
      details: { joinPolicy: wiki.joinPolicy, member, requested: !member && await hasRequested(queries, wiki, actor) },
    })
  }
  if (!can(role, action, wiki.permissions)) refuse(actor, entry)
  return entry
}

export const pending = () => new Problem('wiki-pending', 'This wiki is waiting for approval.')

/** Writes down what someone did. Without a wiki, it concerns the installation. Without an actor, it happened by itself. */
export async function writeLog(
  queries: Queries, entry: { wikiId: string | null; actor: Pick<Actor, 'accountId'> | null; action: LogAction; targetId?: string; details?: Record<string, unknown>; at: Date },
): Promise<void> {
  const { wikiId, actor, action, targetId, details, at } = entry
  await queries.insert(moderationLog).values({ wikiId, actorId: actor?.accountId ?? null, action, targetId, details, createdAt: at })
}
