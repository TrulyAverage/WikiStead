import { type Queries, schema } from '@wikistead/db'
import { and, eq, isNull, type SQL, sql } from 'drizzle-orm'
import { type Entry, findEntry, notAllowed, pending, signedOut, unverified } from './access.ts'
import type { Actor } from './context.ts'
import type { PageName } from './page-names.ts'
import { type Action, can, type Overrides, type Permissions, ROLES } from './permissions.ts'
import { Problem } from './problem.ts'

const { categories, pages } = schema

export type PageRow = Omit<typeof pages.$inferSelect, 'overrides'> & { overrides: Overrides }

export interface PageEntry extends Entry {
  page: PageRow
  category: Overrides
  /** Whether this person may do something with the page. */
  may(action: Action): boolean
}

export const noPage = () => new Problem('no-page', 'There is no page here, or you may not see it.')

/** The first page of a wiki, shown at `/`. */
export const isHome = ({ category, name }: PageName) => category === '' && name === 'home'

export async function categoryOverrides(queries: Queries, wikiId: string, name: string): Promise<Overrides> {
  if (!name) return {}
  const [found] = await queries.select({ overrides: categories.overrides }).from(categories)
    .where(and(eq(categories.wikiId, wikiId), eq(categories.name, name)))
  return (found?.overrides ?? {}) as Overrides
}

/** Throws the reason why someone may not do something they know about. */
export function refuse(actor: Actor | null): never {
  if (!actor) throw signedOut()
  throw actor.verified ? notAllowed() : unverified()
}

/** Finds a page without checking anything except that it exists. */
export async function findPageEntry(
  queries: Queries, actor: Actor | null, pageId: string, { lock = false } = {},
): Promise<PageEntry | null> {
  const query = queries.select().from(pages).where(eq(pages.id, pageId))
  const [row] = lock ? await query.for('no key update') : await query
  if (!row) return null
  const entry = await findEntry(queries, actor, row.wikiId)
  return makeEntry(entry, row as PageRow, await categoryOverrides(queries, row.wikiId, row.category))
}

export function makeEntry(entry: Entry, page: PageRow, category: Overrides): PageEntry {
  const blocked = entry.wiki.status === 'pending' && !entry.member
  return {
    ...entry, page, category,
    may: (action) => !blocked && can(entry.role, action, entry.wiki.permissions, category, page.overrides) && !(isHome(page) && (action === 'rename' || action === 'delete')),
  }
}

/**
 * Lets someone act on a page, or throws. A page they may not view gives the same answer as one that does not exist.
 * Deleted pages exist only for functions that ask for them, and only for people who may delete.
 */
export async function enterPage(
  queries: Queries, actor: Actor | null, pageId: string, action: Action, options: { lock?: boolean; deleted?: boolean } = {},
): Promise<PageEntry> {
  const entry = await findPageEntry(queries, actor, pageId, options)
  if (!entry || !entry.may('view')) throw noPage()
  if (entry.page.deletedAt && !(options.deleted && entry.may('delete'))) throw noPage()
  if (entry.wiki.status === 'pending' && !entry.member) throw pending()
  if (!entry.may(action)) refuse(actor)
  return entry
}

/** The condition that someone with this role may do something with a page. Queries have to join `categories`. */
export function pagesOpenFor(entry: Entry, action: 'view' | 'delete' = 'view'): SQL {
  if (entry.role === 'owner') return sql`true`
  const roles = sql.join(ROLES.slice(0, ROLES.indexOf(entry.role) + 1).map((role) => sql`${role}`), sql`, `)
  const needed = (action: 'view' | 'delete') =>
    sql`coalesce(${pages.overrides}->>${action}, ${categories.overrides}->>${action}, ${(entry.wiki.permissions as Permissions)[action]}) in (${roles})`
  return action === 'view' ? needed('view') : sql`(${needed('view')} and ${needed(action)})`
}

/** The condition that someone may see a page in a list. */
export const visiblePages = (entry: Entry): SQL => and(isNull(pages.deletedAt), pagesOpenFor(entry))!

export const categoryOfPage = and(eq(categories.wikiId, pages.wikiId), eq(categories.name, pages.category))
