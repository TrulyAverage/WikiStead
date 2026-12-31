import { type Queries, schema } from '@wikistead/db'
import { and, desc, eq, gt, inArray, isNull } from 'drizzle-orm'
import type { Entry, WikiRow } from './access.ts'
import { type Role, ROLES } from './permissions.ts'
import { Problem } from './problem.ts'

const { reverts, revisions } = schema

/** Whether someone's work waits for a moderator. */
export interface Standing {
  waits: boolean
  /** How many of their edits count, up to the number needed. */
  approved: number
  needed: number
}

/**
 * Looks up someone's standing on a wiki. Null if the question does not come up, because of their role or because the
 * wiki needs no approval.
 */
export async function standingOf(queries: Queries, wiki: Pick<WikiRow, 'id' | 'approvals'>, role: Role, accountId: string): Promise<Standing | null> {
  const needed = wiki.approvals
  if (needed === 0 || role === 'visitor' || ROLES.indexOf(role) >= ROLES.indexOf('trusted')) return null
  // Someone whose work had to be reverted starts over.
  const [last] = await queries.select({ at: reverts.createdAt }).from(reverts)
    .where(and(eq(reverts.wikiId, wiki.id), eq(reverts.targetId, accountId), isNull(reverts.undoneAt))).orderBy(desc(reverts.createdAt)).limit(1)
  const edits = await queries.select({ id: revisions.id }).from(revisions).where(and(
    eq(revisions.authorId, accountId), eq(revisions.wikiId, wiki.id), inArray(revisions.kind, ['create', 'edit', 'restore', 'rename']),
    last ? gt(revisions.createdAt, last.at) : undefined,
  )).limit(needed)
  return { waits: edits.length < needed, approved: edits.length, needed }
}

export const waits = async (queries: Queries, { wiki, role }: Pick<Entry, 'wiki' | 'role'>, accountId: string): Promise<boolean> =>
  (await standingOf(queries, wiki, role, accountId))?.waits ?? false

/** Refuses what cannot wait for a moderator, such as deleting. */
export async function requireStanding(queries: Queries, { wiki, role }: Pick<Entry, 'wiki' | 'role'>, accountId: string): Promise<void> {
  const standing = await standingOf(queries, wiki, role, accountId)
  if (!standing?.waits) return
  const missing = standing.needed - standing.approved
  throw new Problem('newcomer', `You can do this once a moderator has approved ${missing === 1 ? 'one more change' : `${missing} more changes`} by you on this wiki.`, { details: { missing } })
}
