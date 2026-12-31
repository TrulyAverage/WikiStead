import { type Queries, schema } from '@wikistead/db'
import { and, asc, count, desc, eq, gt, lt, or, sql } from 'drizzle-orm'
import { blocked, enter, type Entry, findEntry, findRole, holdAccount, holdPerson, notAllowed, requireOpen, requireVerified, writeLog } from './access.ts'
import { type Actor, type Context, DAY, later } from './context.ts'
import { checkEmail, checkLine } from './names.ts'
import { can, canSetRole, type MemberRole, type Permissions, type Role } from './permissions.ts'
import { describe, invalid, Problem } from './problem.ts'
import { countAttempt, mailKey } from './rate-limits.ts'
import { createToken, hashToken } from './tokens.ts'

const { accounts, invitations, joinRequests, members, wikis } = schema

const MEMBER_ROLES: readonly MemberRole[] = ['member', 'trusted', 'moderator', 'admin', 'owner']
const PAGE_SIZE = 50
const INVITATION_LIFETIME = 7 * DAY

export interface Member {
  accountId: string
  username: string
  role: MemberRole
  joinedAt: Date
  /** Roles the person asking may give this member. Empty when they may not change it. */
  mayGive: MemberRole[]
  mayRemove: boolean
}

export interface JoinRequest {
  accountId: string
  username: string
  message: string
  createdAt: Date
}

export interface Invitation {
  id: string
  /** The address it was mailed to, if any. */
  email: string | null
  invitedBy: string
  expiresAt: Date
}

const invitationExpired = () => new Problem('link-expired', 'This invitation has expired or was already used.')

/** Refuses people who are blocked, on the ways into a wiki that do not ask for a role. */
function requireFree(entry: Entry): Entry {
  if (entry.block) throw blocked(entry.block)
  return entry
}

export function createMembers(context: Context) {
  const { db } = context

  const selectMembers = () => db
    .select({ accountId: members.accountId, username: accounts.username, role: members.role, joinedAt: members.joinedAt })
    .from(members)
    .innerJoin(accounts, eq(accounts.id, members.accountId))

  /** Adds what someone with the role `own` may do about a member. */
  function withRights(row: Omit<Member, 'mayGive' | 'mayRemove'>, own: Role, wiki: { permissions: Permissions }): Member {
    const manages = can(own, 'manage', wiki.permissions)
    return {
      ...row,
      mayGive: manages ? MEMBER_ROLES.filter((next) => canSetRole(own, row.role, next)) : [],
      mayRemove: manages && canSetRole(own, row.role, 'member'),
    }
  }

  /** Adds someone as a member unless they already are one. Settles an open request either way. */
  async function add(tx: Queries, wikiId: string, accountId: string): Promise<void> {
    await tx.insert(members).values({ wikiId, accountId, role: 'member', joinedAt: context.now() }).onConflictDoNothing()
    await tx.delete(joinRequests).where(and(eq(joinRequests.wikiId, wikiId), eq(joinRequests.accountId, accountId)))
  }

  /** Gives a member another role, or with `null` removes them. The wiki has to be locked. */
  async function change(tx: Queries, wiki: { id: string; permissions: Permissions }, accountId: string, from: MemberRole, to: MemberRole | null) {
    if (from === 'owner' && to !== 'owner') {
      const [owners] = await tx.select({ count: count() }).from(members).where(and(eq(members.wikiId, wiki.id), eq(members.role, 'owner')))
      if (owners!.count <= 1) throw new Problem('last-owner', 'A wiki needs an owner. Make someone else an owner first.')
    }
    const isMember = and(eq(members.wikiId, wiki.id), eq(members.accountId, accountId))
    if (to) await tx.update(members).set({ role: to }).where(isMember)
    else await tx.delete(members).where(isMember)
    if (!to || !can(to, 'moderate', wiki.permissions)) {
      await tx.delete(invitations).where(and(eq(invitations.wikiId, wiki.id), eq(invitations.invitedBy, accountId)))
    }
  }

  async function findInvitation(queries: Queries, token: string) {
    const [found] = await queries
      .select({ id: invitations.id, wikiId: invitations.wikiId, wikiName: wikis.name, address: wikis.address, invitedBy: accounts.username })
      .from(invitations)
      .innerJoin(wikis, eq(wikis.id, invitations.wikiId))
      .innerJoin(accounts, eq(accounts.id, invitations.invitedBy))
      .where(and(eq(invitations.hash, hashToken(token)), gt(invitations.expiresAt, context.now())))
    if (!found) throw invitationExpired()
    return found
  }

  return {
    /** Lists members, highest role first. Pass `next` of one part as `after` to get the following one. */
    async list(actor: Actor | null, wikiId: string, page: { search?: string; after?: string }): Promise<{ members: Member[]; next: string | null }> {
      const { role, wiki } = await enter(db, actor, wikiId, 'view')
      const search = page.search?.trim().toLowerCase().replaceAll('\0', '')
      const [, afterRole, afterName] = /^([a-z]+)\.([a-z0-9-]+)$/.exec(page.after ?? '') ?? []
      const start = MEMBER_ROLES.find((role) => role === afterRole)
      const rows = await selectMembers()
        .where(and(
          eq(members.wikiId, wikiId),
          search ? sql`strpos(${accounts.username}, ${search}) > 0` : undefined,
          start ? or(lt(members.role, start), and(eq(members.role, start), gt(accounts.username, afterName!))) : undefined,
        ))
        .orderBy(desc(members.role), asc(accounts.username))
        .limit(PAGE_SIZE + 1)
      const shown = rows.slice(0, PAGE_SIZE)
      const last = shown.at(-1)
      return {
        members: shown.map((row) => withRights(row, role, wiki)),
        next: rows.length > PAGE_SIZE && last ? `${last.role}.${last.username}` : null,
      }
    },

    /** One member, as the list shows them. */
    async find(actor: Actor | null, wikiId: string, accountId: string): Promise<Member | null> {
      const { role, wiki } = await enter(db, actor, wikiId, 'view')
      const [row] = await selectMembers().where(and(eq(members.wikiId, wikiId), eq(members.accountId, accountId)))
      return row ? withRights(row, role, wiki) : null
    },

    async setRole(actor: Actor | null, wikiId: string, accountId: string, role: MemberRole): Promise<void> {
      if (!MEMBER_ROLES.includes(role)) throw invalid('role', 'Choose one of the roles.')
      await db.transaction(async (tx) => {
        const { wiki, role: own } = await enter(tx, actor, wikiId, 'manage', { lock: true })
        const from = await findRole(tx, wikiId, accountId)
        if (!from) throw new Problem('not-a-member', 'This person is no longer a member.')
        if (from === role) return
        if (!canSetRole(own, from, role)) throw notAllowed('You can only change people below your own role.')
        await change(tx, wiki, accountId, from, role)
        await writeLog(tx, { wikiId, actor: actor!, action: 'role', targetId: accountId, details: { from, to: role }, at: context.now() })
      })
    },

    async remove(actor: Actor | null, wikiId: string, accountId: string): Promise<void> {
      await db.transaction(async (tx) => {
        const { wiki, role: own } = await enter(tx, actor, wikiId, 'manage', { lock: true })
        const from = await findRole(tx, wikiId, accountId)
        if (!from) throw new Problem('not-a-member', 'This person is no longer a member.')
        if (!canSetRole(own, from, 'member')) throw notAllowed('You can only remove people below your own role.')
        await change(tx, wiki, accountId, from, null)
        await writeLog(tx, { wikiId, actor: actor!, action: 'removed', targetId: accountId, details: { from }, at: context.now() })
      })
    },

    async leave(actor: Actor, wikiId: string): Promise<void> {
      await db.transaction(async (tx) => {
        const entry = await findEntry(tx, actor, wikiId, { lock: true })
        requireOpen(entry)
        // Someone who is blocked can leave as well, but `entry.role` is not the one they give up.
        const role = await findRole(tx, wikiId, actor.accountId)
        if (!role) return
        await change(tx, entry.wiki, actor.accountId, role, null)
        await writeLog(tx, { wikiId, actor, action: 'left', details: { from: role }, at: context.now() })
      })
    },

    /** Joins a wiki or asks to. This works on private wikis too, if they accept requests. */
    async join(actor: Actor | null, wikiId: string, message = ''): Promise<'joined' | 'requested'> {
      const { accountId } = requireVerified(actor)
      const entry = await findEntry(db, actor, wikiId)
      const { wiki } = entry
      if (entry.block) throw blocked(entry.block)
      requireOpen(entry)
      if (entry.member) return 'joined'
      if (wiki.joinPolicy === 'invitation') throw new Problem('invitation-needed', 'You need an invitation to join this wiki.')
      if (wiki.joinPolicy === 'request') {
        const text = checkLine('message', message.replace(/\s+/g, ' '), { min: 0, max: 500 })
        await countAttempt(context, { key: `join:${wikiId}:${accountId}`, count: 3, period: 7 * DAY })
        return db.transaction(async (tx) => {
          await holdAccount(tx, accountId)
          await holdPerson(tx, wikiId, accountId, 'change')
          // Someone may have accepted an earlier request since.
          if (requireFree(await findEntry(tx, actor, wikiId, { lock: true })).member) return 'joined'
          await tx.insert(joinRequests).values({ wikiId, accountId, message: text, createdAt: context.now() })
            .onConflictDoUpdate({ target: [joinRequests.wikiId, joinRequests.accountId], set: { message: text } })
          return 'requested'
        })
      }
      await db.transaction(async (tx) => {
        await holdAccount(tx, accountId)
        await holdPerson(tx, wikiId, accountId, 'change')
        requireFree(await findEntry(tx, actor, wikiId))
        await add(tx, wikiId, accountId)
      })
      return 'joined'
    },

    async requests(actor: Actor | null, wikiId: string): Promise<JoinRequest[]> {
      await enter(db, actor, wikiId, 'moderate')
      return db.select({ accountId: accounts.id, username: accounts.username, message: joinRequests.message, createdAt: joinRequests.createdAt })
        .from(joinRequests).innerJoin(accounts, eq(accounts.id, joinRequests.accountId))
        .where(eq(joinRequests.wikiId, wikiId)).orderBy(asc(joinRequests.createdAt)).limit(100)
    },

    async answerRequest(actor: Actor | null, wikiId: string, accountId: string, accept: boolean): Promise<void> {
      await db.transaction(async (tx) => {
        // A deleted account has no requests left, which is found out below.
        await tx.select({ id: accounts.id }).from(accounts).where(eq(accounts.id, accountId)).for('share')
        await enter(tx, actor, wikiId, 'moderate', { lock: true })
        const [request] = await tx.delete(joinRequests)
          .where(and(eq(joinRequests.wikiId, wikiId), eq(joinRequests.accountId, accountId))).returning()
        if (!request) throw new Problem('request-gone', 'Someone else already answered this request.')
        if (accept) await add(tx, wikiId, accountId)
        await writeLog(tx, {
          wikiId, actor: actor!, action: accept ? 'request-accepted' : 'request-declined', targetId: accountId, at: context.now(),
        })
      })
    },

    /** Creates a link that lets one person in, and mails it if an address is given. The link cannot be shown again. */
    async invite(actor: Actor | null, wikiId: string, address = ''): Promise<{ url: string; mailed: boolean }> {
      const { wiki } = await enter(db, actor, wikiId, 'moderate', { active: true })
      const email = address.trim() ? checkEmail(address) : null
      await countAttempt(context, { key: `invite:${actor!.accountId}`, count: 50, period: DAY })
      if (email) await countAttempt(context, { key: mailKey(email), count: 3, period: DAY / 24 })
      const token = createToken()
      await db.transaction(async (tx) => {
        await holdAccount(tx, actor!.accountId)
        await enter(tx, actor, wikiId, 'moderate', { lock: true })
        await tx.insert(invitations).values({
          wikiId, hash: hashToken(token), email, invitedBy: actor!.accountId, expiresAt: later(context, INVITATION_LIFETIME), createdAt: context.now(),
        })
        await writeLog(tx, { wikiId, actor: actor!, action: 'invited', at: context.now() })
      })
      const url = new URL(`/-/invitation?token=${token}`, context.baseUrl).href
      if (!email) return { url, mailed: false }
      const mailed = await context.mailer.send({
        to: email,
        subject: `Invitation to ${wiki.name}`,
        text: `${actor!.username} invites you to join the wiki "${wiki.name}".\n\nOpen this link to accept:\n\n${url}\n\n` +
          `The link works once, for 7 days. If you do not want to join, you can ignore this mail.\n`,
      }).then(() => true, (error) => {
        console.error('Mail could not be sent:', describe(error))
        return false
      })
      return { url, mailed }
    },

    async invitations(actor: Actor | null, wikiId: string): Promise<Invitation[]> {
      await enter(db, actor, wikiId, 'moderate')
      return db.select({ id: invitations.id, email: invitations.email, invitedBy: accounts.username, expiresAt: invitations.expiresAt })
        .from(invitations).innerJoin(accounts, eq(accounts.id, invitations.invitedBy))
        .where(and(eq(invitations.wikiId, wikiId), gt(invitations.expiresAt, context.now()))).orderBy(asc(invitations.createdAt)).limit(100)
    },

    async cancelInvitation(actor: Actor | null, wikiId: string, id: string): Promise<void> {
      await db.transaction(async (tx) => {
        await enter(tx, actor, wikiId, 'moderate', { lock: true })
        const deleted = await tx.delete(invitations).where(and(eq(invitations.wikiId, wikiId), eq(invitations.id, id))).returning()
        if (deleted.length > 0) await writeLog(tx, { wikiId, actor: actor!, action: 'invitation-cancelled', targetId: deleted[0]!.invitedBy, at: context.now() })
      })
    },

    /** What an invitation is for. Whoever has the link may know the wiki's name. */
    async readInvitation(token: string): Promise<{ wikiName: string; invitedBy: string }> {
      const { wikiName, invitedBy } = await findInvitation(db, token)
      return { wikiName, invitedBy }
    },

    async acceptInvitation(actor: Actor | null, token: string): Promise<{ address: string }> {
      const { accountId } = requireVerified(actor)
      return db.transaction(async (tx) => {
        await holdAccount(tx, accountId)
        const { wikiId, address } = await findInvitation(tx, token)
        await holdPerson(tx, wikiId, accountId, 'change')
        const entry = requireFree(await findEntry(tx, actor, wikiId, { lock: true }))
        requireOpen(entry)
        // Someone who is already in leaves the invitation for whoever it was meant for.
        if (entry.member) return { address }
        const [used] = await tx.delete(invitations).where(eq(invitations.hash, hashToken(token))).returning()
        if (!used) throw invitationExpired()
        await add(tx, wikiId, accountId)
        await writeLog(tx, { wikiId, actor: actor!, action: 'invitation-accepted', targetId: used.invitedBy, at: context.now() })
        return { address }
      })
    },
  }
}
