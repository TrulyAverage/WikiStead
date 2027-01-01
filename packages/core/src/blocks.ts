import { schema } from '@wikistead/db'
import { and, desc, eq, gt, isNull, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { enter, findRole, holdPerson, mayModerate, notAllowed, writeLog } from './access.ts'
import { type Actor, type Context, DAY } from './context.ts'
import { checkLine } from './names.ts'
import { invalid, Problem } from './problem.ts'
import { type Author, authorColumns, authorOf } from './revise.ts'
import type { Queries } from '@wikistead/db'
import type { Role } from './permissions.ts'

const { accounts, blocks, invitations, joinRequests, members } = schema

const FARTHEST = 100 * 365 * DAY

export interface BlockInput {
  reason: string
  /** Null for good. */
  until: Date | null
}

export interface BlockedPerson {
  accountId: string
  person: Author
  reason: string
  by: string
  at: Date
  until: Date | null
  mayUnblock: boolean
}

export function checkBlock(context: Context, { reason, until }: BlockInput): BlockInput {
  const text = checkLine('reason', reason, { min: 1, max: 300 })
  if (until) {
    const ahead = until.getTime() - context.now().getTime()
    if (!(ahead > 0)) throw invalid('until', 'Choose a time in the future.')
    if (ahead > FARTHEST) throw invalid('until', 'Choose an earlier time, or block the person permanently.')
  }
  return { reason: text, until }
}

/** Makes sure someone may block a person or revert their work, and tells the person's role. */
export async function judge(queries: Queries, actor: Actor, wikiId: string, own: Role, accountId: string): Promise<Role> {
  const [account] = await queries.select({ id: accounts.id }).from(accounts).where(eq(accounts.id, accountId))
  if (!account) throw new Problem('no-account', 'There is no such person.')
  const target = await findRole(queries, wikiId, accountId) ?? 'user'
  if (accountId === actor.accountId) throw notAllowed('You cannot do this to yourself.')
  if (!mayModerate(own, target)) throw notAllowed('You can only do this to people below your own role.')
  return target
}

/** Blocks someone in a transaction that holds them already. */
export async function addBlock(context: Context, tx: Queries, actor: Actor, wikiId: string, accountId: string, target: Role, { reason, until }: BlockInput): Promise<void> {
  if (target === 'owner') throw notAllowed('An owner cannot be blocked. Give them another role first.')
  const [account] = await tx.select({ importedInto: accounts.importedInto }).from(accounts).where(eq(accounts.id, accountId))
  if (account?.importedInto) throw notAllowed('This person has no account here, so there is nobody to block.')
  const at = context.now()
  const block = { reason, expiresAt: until, blockedBy: actor.accountId, createdAt: at }
  await tx.insert(blocks).values({ wikiId, accountId, ...block }).onConflictDoUpdate({ target: [blocks.wikiId, blocks.accountId], set: block })
  await tx.delete(invitations).where(and(eq(invitations.wikiId, wikiId), eq(invitations.invitedBy, accountId)))
  await tx.delete(joinRequests).where(and(eq(joinRequests.wikiId, wikiId), eq(joinRequests.accountId, accountId)))
  await writeLog(tx, { wikiId, actor, action: 'blocked', targetId: accountId, details: { reason, until }, at })
}

export async function removeBlock(context: Context, tx: Queries, actor: Actor, wikiId: string, accountId: string): Promise<void> {
  const removed = await tx.delete(blocks).where(and(eq(blocks.wikiId, wikiId), eq(blocks.accountId, accountId))).returning()
  if (removed.length > 0) await writeLog(tx, { wikiId, actor, action: 'unblocked', targetId: accountId, at: context.now() })
}

export function createBlocks(context: Context) {
  const { db } = context

  return {
    /** Keeps someone from taking part. They keep their role for the time after. */
    async block(actor: Actor | null, wikiId: string, accountId: string, input: BlockInput): Promise<void> {
      await enter(db, actor, wikiId, 'moderate')
      const block = checkBlock(context, input)
      await db.transaction(async (tx) => {
        // Waits for what the person is saving right now, and lets nothing in after it.
        await holdPerson(tx, wikiId, accountId, 'judge')
        const { role } = await enter(tx, actor, wikiId, 'moderate', { lock: true })
        await addBlock(context, tx, actor!, wikiId, accountId, await judge(tx, actor!, wikiId, role, accountId), block)
      })
    },

    async unblock(actor: Actor | null, wikiId: string, accountId: string): Promise<void> {
      await db.transaction(async (tx) => {
        const { role } = await enter(tx, actor, wikiId, 'moderate', { lock: true })
        await judge(tx, actor!, wikiId, role, accountId)
        await removeBlock(context, tx, actor!, wikiId, accountId)
      })
    },

    /** People who are blocked now, the latest first. */
    async list(actor: Actor | null, wikiId: string): Promise<BlockedPerson[]> {
      const { role } = await enter(db, actor, wikiId, 'moderate')
      const moderator = alias(accounts, 'moderator')
      const rows = await db.select({ block: blocks, person: authorColumns, by: moderator.username, role: members.role }).from(blocks)
        .innerJoin(accounts, eq(accounts.id, blocks.accountId)).innerJoin(moderator, eq(moderator.id, blocks.blockedBy))
        .leftJoin(members, and(eq(members.wikiId, blocks.wikiId), eq(members.accountId, blocks.accountId)))
        .where(and(eq(blocks.wikiId, wikiId), or(isNull(blocks.expiresAt), gt(blocks.expiresAt, sql`now()`)))).orderBy(desc(blocks.createdAt)).limit(500)
      return rows.map(({ block, person, by, role: target }) => ({
        accountId: block.accountId, person: authorOf(person), reason: block.reason, by, at: block.createdAt, until: block.expiresAt,
        mayUnblock: block.accountId !== actor!.accountId && mayModerate(role, target ?? 'user'),
      }))
    },
  }
}
