import { type Queries, schema } from '@wikistead/db'
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm'
import { noWiki, notAllowed, requireOperator, writeLog } from './access.ts'
import { onlyOwnerOf } from './accounts.ts'
import { type Actor, type Context, later } from './context.ts'
import type { LogAction } from './log-actions.ts'
import { type LogEntry, readLog } from './log.ts'
import { checkLine } from './names.ts'
import { invalid, Problem } from './problem.ts'
import { DELETED_FOR, removeWiki } from './removal.ts'
import type { createReports } from './reports.ts'
import { authorOf } from './revise.ts'
import { discardExports } from './transfers.ts'
import { type Deletion, deletionOf, type Lettering, type WikiStatus } from './wikis.ts'

const { accountAddresses, accounts, accountTokens, invitations, members, moderationLog, pages, sessions, wikis } = schema

export const FRONT_PAGE_SIZE = 10

export interface Suspension {
  at: Date
  reason: string
}

export interface WikiCard {
  id: string
  address: string
  name: string
  status: WikiStatus
  suspended: Suspension | null
  deleted: Deletion | null
  /** Set if the owners may not export it. */
  exportRefused: { reason: string } | null
  /** Set if the CSS of its themes is switched off. */
  cssOff: Suspension | null
  createdBy: string | null
  createdAt: Date
  members: number
  pages: number
  owners: string[]
}

export interface AccountCard {
  accountId: string
  username: string
  email: string
  verified: boolean
  operator: boolean
  createdAt: Date
  deleted: boolean
  suspended: Suspension | null
  /** Where the account was used from in the last 90 days, the latest first. */
  addresses: { address: string; days: string[] }[]
  /** Other accounts used from the same addresses. */
  sharedWith: { username: string; address: string }[]
  /** Wikis nobody can manage while the account is suspended. */
  onlyOwnerOf: { address: string; name: string }[]
}

const clean = (name: string) => name.replaceAll('\0', '').trim().toLowerCase()
const named = ({ address, name }: { address: string; name: string }) => ({ wiki: address, name })
const suspensionOf = ({ suspendedAt, suspendedReason }: { suspendedAt: Date | null; suspendedReason: string | null }): Suspension | null =>
  suspendedAt && { at: suspendedAt, reason: suspendedReason ?? '' }
export const cssOffOf = ({ cssOffAt, cssOffReason }: { cssOffAt: Date | null; cssOffReason: string | null }): Suspension | null => cssOffAt && { at: cssOffAt, reason: cssOffReason ?? '' }
const alreadySuspended = () => new Problem('already-suspended', 'This is already suspended.')
const noAccount = () => new Problem('no-account', 'There is no account with this name or address.')

/** Tasks of the people who run an installation. They have no special rights on wikis they have not joined. */
export function createOperator(context: Context, reports: ReturnType<typeof createReports>) {
  const { db } = context
  const write = (tx: Queries, actor: Actor, action: LogAction, { wikiId = null, ...more }: { wikiId?: string | null; targetId?: string; details?: Record<string, unknown> }) =>
    writeLog(tx, { wikiId, actor, action, at: context.now(), ...more })

  return {
    /** Makes someone an operator, or stops them being one. For the command line only: it does not check who is asking. */
    async appoint(username: string, operator: boolean): Promise<void> {
      const changed = await db.update(accounts).set({ isOperator: operator }).where(and(eq(accounts.username, username.trim().toLowerCase()), isNull(accounts.deletedAt))).returning()
      if (changed.length === 0) throw new Problem('no-account', `There is no account named "${username}".`)
    },

    /** An operator by name. For the command line only: it does not check who is asking. */
    async named(username: string): Promise<Actor> {
      const [account] = await db.select().from(accounts).where(and(eq(accounts.username, clean(username)), eq(accounts.isOperator, true), isNull(accounts.deletedAt)))
      if (!account) throw new Problem('no-account', `There is no operator named "${username}".`)
      return { accountId: account.id, username: account.username, verified: true, operator: true }
    },

    /** Reports about wikis. */
    reports: reports.listForOperators,
    settleReports: reports.settleForOperators,

    async pending(actor: Actor | null): Promise<{ id: string; address: string; name: string; createdBy: string | null; createdAt: Date }[]> {
      requireOperator(actor)
      return db.select({ id: wikis.id, address: wikis.address, name: wikis.name, createdBy: accounts.username, createdAt: wikis.createdAt })
        .from(wikis).leftJoin(accounts, eq(accounts.id, wikis.createdBy))
        .where(eq(wikis.status, 'pending')).orderBy(asc(wikis.createdAt)).limit(100)
    },

    async approve(actor: Actor | null, wikiId: string): Promise<void> {
      requireOperator(actor)
      await db.transaction(async (tx) => {
        const [wiki] = await tx.update(wikis).set({ status: 'active' }).where(and(eq(wikis.id, wikiId), eq(wikis.status, 'pending'))).returning()
        if (!wiki) throw noWiki()
        await write(tx, actor!, 'wiki-approved', { details: named(wiki) })
      })
    },

    /** Deletes a wiki that was never approved, which frees its address. */
    async decline(actor: Actor | null, wikiId: string): Promise<void> {
      requireOperator(actor)
      await db.transaction(async (tx) => {
        const wiki = await removeWiki(context, tx, wikiId, ({ status }) => status === 'pending')
        if (!wiki) throw noWiki()
        await write(tx, actor!, 'wiki-declined', { details: named(wiki) })
      })
    },

    async findWiki(actor: Actor | null, address: string): Promise<WikiCard> {
      requireOperator(actor)
      const [wiki] = await db.select().from(wikis).where(eq(wikis.address, clean(address)))
      if (!wiki) throw noWiki()
      const [creator] = wiki.createdBy ? await db.select({ username: accounts.username }).from(accounts).where(eq(accounts.id, wiki.createdBy)) : []
      const owners = await db.select({ username: accounts.username }).from(members).innerJoin(accounts, eq(accounts.id, members.accountId))
        .where(and(eq(members.wikiId, wiki.id), eq(members.role, 'owner'))).orderBy(asc(accounts.username)).limit(20)
      return {
        id: wiki.id, address: wiki.address, name: wiki.name, status: wiki.status, suspended: suspensionOf(wiki), deleted: deletionOf(wiki), exportRefused: wiki.exportRefusedAt && { reason: wiki.exportRefusedReason ?? '' }, cssOff: cssOffOf(wiki), createdBy: creator?.username ?? null, createdAt: wiki.createdAt,
        members: await db.$count(members, eq(members.wikiId, wiki.id)), pages: await db.$count(pages, and(eq(pages.wikiId, wiki.id), isNull(pages.deletedAt))), owners: owners.map(({ username }) => username),
      }
    },

    /** Closes a wiki for everyone. Nothing in it is lost, and nobody else can take its address. */
    async suspendWiki(actor: Actor | null, wikiId: string, reason: string): Promise<void> {
      const person = requireOperator(actor)
      const text = checkLine('reason', reason, { min: 1, max: 300 })
      await db.transaction(async (tx) => {
        const [wiki] = await tx.select().from(wikis).where(eq(wikis.id, wikiId)).for('no key update')
        if (wiki?.status === 'suspended') throw alreadySuspended()
        if (wiki?.status !== 'active') throw noWiki()
        await tx.update(wikis).set({ status: 'suspended', suspendedAt: context.now(), suspendedReason: text }).where(eq(wikis.id, wikiId))
        await write(tx, person, 'wiki-suspended', { details: { ...named(wiki), reason: text } })
        await write(tx, person, 'wiki-suspended', { wikiId, details: { operator: true, reason: text } })
      })
    },

    async resumeWiki(actor: Actor | null, wikiId: string): Promise<void> {
      const person = requireOperator(actor)
      await db.transaction(async (tx) => {
        const [wiki] = await tx.update(wikis).set({ status: 'active', suspendedAt: null, suspendedReason: null }).where(and(eq(wikis.id, wikiId), eq(wikis.status, 'suspended'))).returning()
        if (!wiki) return
        await write(tx, person, 'wiki-resumed', { details: named(wiki) })
        await write(tx, person, 'wiki-resumed', { wikiId, details: { operator: true } })
      })
    },

    /** Deletes a wiki as its owner could, or right away. Only an operator can take this back, for as long as there is time. */
    async deleteWiki(actor: Actor | null, wikiId: string, { reason, now }: { reason: string; now: boolean }): Promise<void> {
      const person = requireOperator(actor)
      const text = checkLine('reason', reason, { min: 1, max: 300 })
      await db.transaction(async (tx) => {
        const [wiki] = await tx.select().from(wikis).where(eq(wikis.id, wikiId)).for('update')
        if (!wiki || wiki.status === 'restoring') throw noWiki()
        await write(tx, person, 'wiki-deleted', { details: { ...named(wiki), reason: text, now } })
        if (now) {
          await removeWiki(context, tx, wikiId)
          return
        }
        await tx.update(wikis).set({
          status: 'deleted', statusBefore: wiki.status === 'deleted' ? wiki.statusBefore : wiki.status, deletedReason: text, deleteAt: wiki.deleteAt ?? later(context, DELETED_FOR),
        }).where(eq(wikis.id, wikiId))
        await write(tx, person, 'wiki-deleted', { wikiId, details: { operator: true, reason: text } })
      })
    },

    /** Keeps the owners from exporting a wiki, and takes the archives there are away. */
    async refuseExport(actor: Actor | null, wikiId: string, reason: string): Promise<void> {
      const person = requireOperator(actor)
      const text = checkLine('reason', reason, { min: 1, max: 300 })
      await db.transaction(async (tx) => {
        const [wiki] = await tx.update(wikis).set({ exportRefusedAt: context.now(), exportRefusedReason: text }).where(eq(wikis.id, wikiId)).returning()
        if (!wiki) throw noWiki()
        await discardExports(context, tx, wikiId)
        await write(tx, person, 'export-refused', { details: { ...named(wiki), reason: text } })
      })
    },

    async allowExport(actor: Actor | null, wikiId: string): Promise<void> {
      const person = requireOperator(actor)
      await db.transaction(async (tx) => {
        const [wiki] = await tx.update(wikis).set({ exportRefusedAt: null, exportRefusedReason: null }).where(and(eq(wikis.id, wikiId), isNotNull(wikis.exportRefusedAt))).returning()
        if (wiki) await write(tx, person, 'export-allowed', { details: named(wiki) })
      })
    },

    /** Takes the CSS away that people wrote for the themes of a wiki. Their settings still count, and nothing is lost. */
    async switchCssOff(actor: Actor | null, wikiId: string, reason: string): Promise<void> {
      const person = requireOperator(actor)
      const text = checkLine('reason', reason, { min: 1, max: 300 })
      await db.transaction(async (tx) => {
        const [wiki] = await tx.select().from(wikis).where(eq(wikis.id, wikiId)).for('no key update')
        if (!wiki || wiki.status === 'restoring') throw noWiki()
        if (wiki.cssOffAt) throw new Problem('already-suspended', 'The CSS of this wiki is already switched off.')
        await tx.update(wikis).set({ cssOffAt: context.now(), cssOffReason: text }).where(eq(wikis.id, wikiId))
        await write(tx, person, 'css-off', { details: { ...named(wiki), reason: text } })
        await write(tx, person, 'css-off', { wikiId, details: { operator: true, reason: text } })
      })
    },

    async switchCssOn(actor: Actor | null, wikiId: string): Promise<void> {
      const person = requireOperator(actor)
      await db.transaction(async (tx) => {
        const [wiki] = await tx.update(wikis).set({ cssOffAt: null, cssOffReason: null }).where(and(eq(wikis.id, wikiId), isNotNull(wikis.cssOffAt))).returning()
        if (!wiki) return
        await write(tx, person, 'css-on', { details: named(wiki) })
        await write(tx, person, 'css-on', { wikiId, details: { operator: true } })
      })
    },

    /** Finds an account by its username or email address. */
    async findAccount(actor: Actor | null, name: string): Promise<AccountCard> {
      requireOperator(actor)
      const wanted = clean(name)
      // An address that is not confirmed may stand in several accounts.
      const [account] = wanted === '' ? [] : await db.select().from(accounts).where(wanted.includes('@') ? eq(accounts.email, wanted) : eq(accounts.username, wanted))
        .orderBy(sql`${accounts.emailVerifiedAt} is null`, desc(accounts.createdAt)).limit(1)
      if (!account) throw noAccount()
      const days = await db.select({ address: accountAddresses.address, day: accountAddresses.day }).from(accountAddresses)
        .where(eq(accountAddresses.accountId, account.id)).orderBy(desc(accountAddresses.day), asc(accountAddresses.address))
      const addresses = new Map<string, string[]>()
      for (const { address, day } of days) addresses.set(address, [...addresses.get(address) ?? [], day])
      const sharedWith = await db.selectDistinct({ username: accounts.username, address: accountAddresses.address }).from(accountAddresses)
        .innerJoin(accounts, eq(accounts.id, accountAddresses.accountId))
        .where(and(ne(accountAddresses.accountId, account.id), inArray(accountAddresses.address, db.select({ address: accountAddresses.address }).from(accountAddresses).where(eq(accountAddresses.accountId, account.id)))))
        .orderBy(asc(accounts.username), asc(accountAddresses.address)).limit(100)
      return {
        accountId: account.id, username: account.username, email: account.email, verified: account.emailVerifiedAt !== null, operator: account.isOperator, createdAt: account.createdAt,
        deleted: account.deletedAt !== null, suspended: suspensionOf(account), addresses: [...addresses].map(([address, days]) => ({ address, days })), sharedWith, onlyOwnerOf: await onlyOwnerOf(db, account.id),
      }
    },

    /** Shuts an account out of the whole installation. What the person wrote stays. */
    async suspendAccount(actor: Actor | null, accountId: string, reason: string): Promise<void> {
      const person = requireOperator(actor)
      const text = checkLine('reason', reason, { min: 1, max: 300 })
      await db.transaction(async (tx) => {
        const [account] = await tx.select().from(accounts).where(eq(accounts.id, accountId)).for('no key update')
        if (!account || account.deletedAt) throw noAccount()
        if (account.isOperator) throw notAllowed('An operator cannot be suspended. Take that role away on the command line first.')
        if (account.suspendedAt) throw alreadySuspended()
        await tx.update(accounts).set({ suspendedAt: context.now(), suspendedReason: text }).where(eq(accounts.id, accountId))
        await tx.delete(sessions).where(eq(sessions.accountId, accountId))
        await tx.delete(accountTokens).where(eq(accountTokens.accountId, accountId))
        await tx.delete(invitations).where(eq(invitations.invitedBy, accountId))
        await write(tx, person, 'account-suspended', { targetId: accountId, details: { reason: text } })
      })
    },

    async resumeAccount(actor: Actor | null, accountId: string): Promise<void> {
      const person = requireOperator(actor)
      await db.transaction(async (tx) => {
        const resumed = await tx.update(accounts).set({ suspendedAt: null, suspendedReason: null }).where(and(eq(accounts.id, accountId), isNotNull(accounts.suspendedAt))).returning()
        if (resumed.length > 0) await write(tx, person, 'account-resumed', { targetId: accountId })
      })
    },

    /** What operators did, the latest first. */
    async log(actor: Actor | null, { before }: { before?: string }): Promise<{ entries: LogEntry[]; next: string | null }> {
      requireOperator(actor)
      const { rows, next } = await readLog(db, isNull(moderationLog.wikiId), before)
      return { next, entries: rows.map(({ log, actor, target }) => ({
        id: log.id, at: log.createdAt, action: log.action as LogAction, actor: actor && authorOf(actor), target: target && authorOf(target), details: log.details, page: null, hidden: false, imported: false,
      })) }
    },

    /** Addresses picked for the front page, including those that visitors cannot see at the moment. */
    async frontPage(actor: Actor | null): Promise<string[]> {
      requireOperator(actor)
      return (await picked(context)).map((wiki) => wiki.address)
    },

    async setFrontPage(actor: Actor | null, addresses: string[]): Promise<void> {
      requireOperator(actor)
      const wanted = [...new Set(addresses.map((address) => address.replaceAll('\0', '').trim().toLowerCase()).filter(Boolean))]
      if (wanted.length > FRONT_PAGE_SIZE) throw invalid('addresses', `Choose at most ${FRONT_PAGE_SIZE} wikis.`)
      await db.transaction(async (tx) => {
        const found = wanted.length === 0 ? [] : await tx.select({ address: wikis.address }).from(wikis)
          .where(and(inArray(wikis.address, wanted), eq(wikis.status, 'active')))
        const missing = wanted.filter((address) => !found.some((wiki) => wiki.address === address))
        if (missing.length > 0) throw invalid('addresses', `There is no wiki at: ${missing.join(', ')}.`)
        await tx.update(wikis).set({ frontPagePosition: null }).where(isNotNull(wikis.frontPagePosition))
        for (const [position, address] of wanted.entries()) {
          await tx.update(wikis).set({ frontPagePosition: position }).where(eq(wikis.address, address))
        }
      })
    },
  }
}

/** Wikis for the front page, in the operator's order. Leaves out those that visitors may not see. */
export async function frontPage(context: Context): Promise<{ name: string; address: string; lettering: Lettering }[]> {
  return (await picked(context))
    .filter((wiki) => wiki.permissions.view === 'visitor' && wiki.status === 'active')
    .slice(0, FRONT_PAGE_SIZE)
    .map(({ name, address, lettering }) => ({ name, address, lettering: lettering as Lettering }))
}

const picked = (context: Context) =>
  context.db.select().from(wikis).where(isNotNull(wikis.frontPagePosition)).orderBy(asc(wikis.frontPagePosition))
