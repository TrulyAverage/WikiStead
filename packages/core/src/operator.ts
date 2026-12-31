import { schema } from '@wikistead/db'
import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm'
import { noWiki, requireOperator } from './access.ts'
import type { Actor, Context } from './context.ts'
import { discardFiles } from './file-removal.ts'
import { invalid, Problem } from './problem.ts'
import type { createReports } from './reports.ts'
import type { Lettering } from './wikis.ts'

const { accounts, files, wikis } = schema

export const FRONT_PAGE_SIZE = 10

/** Tasks of the people who run an installation. They have no special rights on wikis they have not joined. */
export function createOperator(context: Context, reports: ReturnType<typeof createReports>) {
  const { db } = context

  return {
    /** Makes someone an operator, or stops them being one. For the command line only: it does not check who is asking. */
    async appoint(username: string, operator: boolean): Promise<void> {
      const changed = await db.update(accounts).set({ isOperator: operator }).where(eq(accounts.username, username.trim().toLowerCase())).returning()
      if (changed.length === 0) throw new Problem('no-account', `There is no account named "${username}".`)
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
      const changed = await db.update(wikis).set({ status: 'active' }).where(and(eq(wikis.id, wikiId), eq(wikis.status, 'pending'))).returning()
      if (changed.length === 0) throw noWiki()
    },

    /** Deletes a wiki that was never approved, which frees its address. */
    async decline(actor: Actor | null, wikiId: string): Promise<void> {
      requireOperator(actor)
      await db.transaction(async (tx) => {
        const [wiki] = await tx.select({ status: wikis.status }).from(wikis).where(eq(wikis.id, wikiId)).for('update')
        if (wiki?.status !== 'pending') throw noWiki()
        await discardFiles(context, tx, eq(files.wikiId, wikiId))
        await tx.delete(wikis).where(eq(wikis.id, wikiId))
      })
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
