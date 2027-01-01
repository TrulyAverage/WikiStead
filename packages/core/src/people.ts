import { type Queries, schema } from '@wikistead/db'
import { and, eq, isNotNull, ne } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { type Block, blockIsOn, enter, findEntry, mayModerate, notAllowed, requireActor, writeLog } from './access.ts'
import type { Actor, Context } from './context.ts'
import type { createHistory } from './history.ts'
import { can, type MemberRole, ROLES } from './permissions.ts'
import { Problem } from './problem.ts'
import type { createReverts, RevertSummary } from './reverts.ts'
import { type Author, authorOf } from './revise.ts'
import { type Standing, standingOf } from './standing.ts'

const { accounts, blocks, members, waitingChanges } = schema

export interface Profile {
  accountId: string
  person: Author
  /** Null for people who have not joined. */
  role: MemberRole | null
  joinedAt: Date | null
  /** These two are for moderators and the person, and `reverts` only for moderators. */
  standing: Standing | null
  block: (Block & { by: string }) | null
  reverts: RevertSummary[]
  /** Whether the reader may block the person and revert their work. */
  mayModerate: boolean
  /** Whether the reader may take the name away from someone who came with an archive. */
  mayForget: boolean
}

const noPerson = () => new Problem('no-person', 'There is nobody with this name on this wiki.')

export function createPeople({ db, now }: Context, history: ReturnType<typeof createHistory>, reverts: ReturnType<typeof createReverts>) {
  async function blockOf(queries: Queries, wikiId: string, accountId: string): Promise<Profile['block']> {
    const moderator = alias(accounts, 'moderator')
    const [block] = await queries.select({ reason: blocks.reason, until: blocks.expiresAt, by: moderator.username }).from(blocks).innerJoin(moderator, eq(moderator.id, blocks.blockedBy))
      .where(and(eq(blocks.wikiId, wikiId), eq(blocks.accountId, accountId), blockIsOn))
    return block ?? null
  }

  const isFormer = (wikiId: string) => and(eq(accounts.importedInto, wikiId), isNotNull(accounts.importedRole), ne(accounts.importedRole, 'member'))
  async function requireOwner(queries: Queries, actor: Actor | null, wikiId: string): Promise<void> {
    if ((await enter(queries, requireActor(actor), wikiId, 'view')).role !== 'owner') throw notAllowed('Only an owner can do this.')
  }

  return {
    /** Takes the name away from an author who came with an archive. This cannot be undone. */
    async forget(actor: Actor | null, wikiId: string, accountId: string): Promise<void> {
      const person = requireActor(actor)
      const { role } = await findEntry(db, person, wikiId)
      if (!person.operator) await requireOwner(db, actor, wikiId)
      if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(accountId)) throw noPerson()
      await db.transaction(async (tx) => {
        const [author] = await tx.select({ name: accounts.importedName }).from(accounts).where(and(eq(accounts.id, accountId), eq(accounts.importedInto, wikiId))).for('no key update')
        if (!author) throw noPerson()
        if (author.name === null) return
        await tx.update(accounts).set({ importedName: null }).where(eq(accounts.id, accountId))
        await writeLog(tx, { wikiId, actor: person, action: 'author-forgotten', targetId: accountId, details: role === 'owner' ? {} : { operator: true }, at: now() })
      })
    },

    /** Who had which role before the wiki was restored here, for inviting them. */
    async former(actor: Actor | null, wikiId: string): Promise<{ name: string; role: MemberRole }[]> {
      await requireOwner(db, actor, wikiId)
      const rows = await db.select({ name: accounts.importedName, role: accounts.importedRole }).from(accounts).where(and(isFormer(wikiId), isNotNull(accounts.importedName)))
      return rows.map(({ name, role }) => ({ name: name!, role: role! })).sort((a, b) => ROLES.indexOf(b.role) - ROLES.indexOf(a.role) || a.name.localeCompare(b.name, 'en')).slice(0, 200)
    },

    /** Forgets the roles people had before. */
    async dismissFormer(actor: Actor | null, wikiId: string): Promise<void> {
      await requireOwner(db, actor, wikiId)
      await db.update(accounts).set({ importedRole: null }).where(isFormer(wikiId))
    },

    /** Someone as others on a wiki know them. A person the reader cannot know about is the same as one who does not exist. */
    async find(actor: Actor | null, wikiId: string, username: string): Promise<Profile> {
      const { role: own, wiki } = await enter(db, actor, wikiId, 'view')
      const name = username.trim().toLowerCase()
      if (name.includes('\0')) throw noPerson()
      const [found] = await db.select({ account: accounts, role: members.role, joinedAt: members.joinedAt }).from(accounts)
        .leftJoin(members, and(eq(members.accountId, accounts.id), eq(members.wikiId, wikiId))).where(eq(accounts.username, name))
      if (!found) throw noPerson()
      const { account: { id: accountId, ...account }, role, joinedAt } = found
      const moderates = can(own, 'moderate', wiki.permissions)
      const block = moderates || accountId === actor?.accountId ? await blockOf(db, wikiId, accountId) : null
      const past = moderates ? await reverts.list(actor, wikiId, accountId) : []
      const known = role !== null || block !== null || past.length > 0
        || (moderates && (await db.select({ id: waitingChanges.id }).from(waitingChanges).where(and(eq(waitingChanges.wikiId, wikiId), eq(waitingChanges.authorId, accountId))).limit(1)).length > 0)
        || (await history.changes(actor, wikiId, { person: name })).changes.length > 0
      if (!known) throw noPerson()
      return {
        accountId, person: authorOf(account), role, joinedAt, block, reverts: past,
        standing: (moderates || accountId === actor?.accountId) && !account.deletedAt ? await standingOf(db, wiki, role ?? 'user', accountId) : null,
        mayModerate: moderates && accountId !== actor!.accountId && mayModerate(own, role ?? 'user'),
        mayForget: account.importedInto === wikiId && account.importedName !== null && (own === 'owner' || actor?.operator === true),
      }
    },
  }
}
