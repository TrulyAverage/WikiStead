import { randomUUID } from 'node:crypto'
import { type Queries, schema } from '@wikistead/db'
import { and, eq, isNull, type SQL } from 'drizzle-orm'
import { type Entry, findEntry, holdPerson, refuse } from './access.ts'
import { checkContent } from './content.ts'
import type { Actor, Context } from './context.ts'
import type { Heavy } from './heavy.ts'
import { categoryOverrides, makeEntry, type PageEntry, type PageRow } from './page-access.ts'
import { formatPageName, type PageName } from './page-names.ts'
import { can, type Overrides, type Role } from './permissions.ts'
import { Problem, violatedConstraint } from './problem.ts'
import { nameChoice } from './themes.ts'
import { addContent, authorOf, findRevision, revise, type StoredContent } from './revise.ts'
import { saveWords } from './search.ts'
import { type Content, fingerprint, type Merge } from './versions.ts'
import type { License } from './wikis.ts'

const { files, fileVersions, pages, redirects, revisions } = schema

/** Who a change belongs to, and who let it through if it had to wait. */
export interface Origin {
  author: Pick<Actor, 'accountId'>
  approvedBy?: string
  /** The license of the wiki when the text was sent. Without it, the one it has now. */
  license?: License
}

export const sameAddress = (one: PageName, other: PageName) => one.category === other.category && one.name === other.name
export const plain = ({ title, tags, theme, document }: Content): Content => ({ title, tags, theme, document })
export const same = (one: Content, other: Content) => fingerprint(plain(one)) === fingerprint(plain(other))

const addressIs = ({ category, name }: PageName): SQL => and(eq(pages.category, category), eq(pages.name, name))!
export const redirectIs = (wikiId: string, { category, name }: PageName) =>
  and(eq(redirects.wikiId, wikiId), eq(redirects.category, category), eq(redirects.name, name))

/** Finds the page at an address, whoever may see it. */
export async function pageAt(queries: Queries, entry: Entry, address: PageName): Promise<PageEntry | null> {
  const [row] = await queries.select().from(pages).where(and(eq(pages.wikiId, entry.wiki.id), addressIs(address), isNull(pages.deletedAt)))
  return row ? makeEntry(entry, row as PageRow, await categoryOverrides(queries, entry.wiki.id, row.category)) : null
}

/** Finds the page a former address leads to, whoever may see it. */
export async function redirectAt(queries: Queries, entry: Entry, address: PageName): Promise<PageEntry | null> {
  const [row] = await queries.select({ page: pages }).from(redirects)
    .innerJoin(pages, eq(pages.id, redirects.pageId))
    .where(and(redirectIs(entry.wiki.id, address), isNull(pages.deletedAt)))
  return row ? makeEntry(entry, row.page as PageRow, await categoryOverrides(queries, entry.wiki.id, row.page.category)) : null
}

export const pageExists = (visible: boolean) => new Problem(
  'page-exists', visible ? 'There is already a page at this address.' : 'This address cannot be used. Choose another one.', { field: 'address', details: { visible } },
)

/** Refuses an address that already leads to a page other than this one. */
export async function requireUnused(queries: Queries, entry: Entry, address: PageName, pageId: string | null): Promise<void> {
  const old = await redirectAt(queries, entry, address)
  if (!old || old.page.id === pageId) return
  const visible = old.may('view')
  throw new Problem('old-address', visible
    ? `This is an old address of the page ${formatPageName(old.page)}. Remove it there first, or choose another one.`
    : 'This address cannot be used. Choose another one.', { field: 'address', details: { page: visible ? formatPageName(old.page) : null } })
}

/**
 * Makes sure an address leads to nothing else. Leftovers of the page itself or of deleted pages are removed. Call this
 * after taking the address, so that nobody slips in between.
 */
async function claimAddress(queries: Queries, entry: Entry, address: PageName, pageId: string): Promise<void> {
  await requireUnused(queries, entry, address, pageId)
  await queries.delete(redirects).where(redirectIs(entry.wiki.id, address))
}

export async function mayCreate(queries: Queries, actor: Actor | null, entry: Entry, { category }: PageName): Promise<void> {
  const { role, wiki } = entry
  if (!can(role, 'create', wiki.permissions, await categoryOverrides(queries, wiki.id, category))) refuse(actor, entry)
}

/** Who can read a page now, and who could at another address. Null if that stays the same. */
export async function viewersAfter(queries: Queries, { page, wiki, category }: PageEntry, to: PageName): Promise<{ before: Role; after: Role } | null> {
  const readers = (rules: Overrides) => page.overrides.view ?? rules.view ?? wiki.permissions.view
  const [before, after] = [readers(category), readers(await categoryOverrides(queries, wiki.id, to.category))]
  return before === after ? null : { before, after }
}

/** Checks that someone may move a page into the category of its new address, and that they know who can read it there. */
export async function mayMove(queries: Queries, actor: Actor | null, entry: PageEntry, to: PageName, viewers?: Role): Promise<void> {
  if (entry.page.category === to.category) return
  await mayCreate(queries, actor, entry, to)
  const change = await viewersAfter(queries, entry, to)
  if (!change || viewers === change.after) return
  throw new Problem('viewers-change', 'Other people can read the page in this category. Check that this is what you want.', { field: 'viewers', details: { ...change } })
}

/** Runs a change that cannot overlap with someone blocking its author or reverting their work. */
export function changeAs<Result>(context: Context, { accountId }: Pick<Actor, 'accountId'>, wikiId: string, change: (tx: Queries) => Promise<Result>): Promise<Result> {
  return context.db.transaction(async (tx) => {
    await holdPerson(tx, wikiId, accountId, 'change')
    return change(tx)
  })
}

/** Runs a change that gives a page an address. If another page has it, the problem says so, as far as `actor` may know. */
export async function takeAddress<Result>(
  context: Context, actor: Actor, author: Pick<Actor, 'accountId'>, wikiId: string, address: PageName, change: (tx: Queries) => Promise<Result>,
): Promise<Result> {
  try {
    return await changeAs(context, author, wikiId, change)
  } catch (error) {
    if (violatedConstraint(error) !== 'pages_address') throw error
    const other = await pageAt(context.db, await findEntry(context.db, actor, wikiId), address)
    throw pageExists(other?.may('view') ?? false)
  }
}

/** Adds a page. Returns null if the address is taken. */
export async function insertPage(
  context: Context, queries: Queries, wikiId: string, { category, name }: PageName, { author, approvedBy, license }: Origin, content: Content, summary: string,
): Promise<PageRow | null> {
  const contentId = randomUUID()
  const at = context.now()
  const [page] = await queries.insert(pages).values({ wikiId, category, name, contentId, revision: 1, createdAt: at, changedAt: at })
    .onConflictDoNothing({ target: [pages.wikiId, pages.category, pages.name], where: isNull(pages.deletedAt) }).returning()
  if (!page) return null
  await addContent(queries, page.id, content, { id: contentId, license })
  await saveWords(queries, page.id, contentId, content)
  await queries.insert(revisions).values({
    wikiId, pageId: page.id, number: 1, kind: 'create', contentId, category, name, authorId: author.accountId, approvedBy, summary, createdAt: at,
  })
  return page as PageRow
}

/** Adds a page and frees its address from old redirects. Returns null if another page has the address. */
export async function applyCreate(context: Context, tx: Queries, entry: Entry, address: PageName, origin: Origin, content: Content, summary: string): Promise<PageRow | null> {
  const page = await insertPage(context, tx, entry.wiki.id, address, origin, content, summary)
  if (page) await claimAddress(tx, entry, address, page.id)
  return page
}

/** Gives a page new text. The page has to be locked. Returns the number of the new revision. */
export async function applyEdit(context: Context, tx: Queries, page: PageRow, { author, approvedBy, license }: Origin, content: Content, summary: string): Promise<number> {
  const contentId = await addContent(tx, page.id, content, { license })
  await saveWords(tx, page.id, contentId, content)
  return revise(context, tx, author, page, { kind: 'edit', summary, contentId, approvedBy })
}

/** Gives a page another address. The page has to be locked. */
export async function applyRename(
  context: Context, tx: Queries, entry: PageEntry, { author, approvedBy }: Origin, { to, keepRedirect, summary }: { to: PageName; keepRedirect: boolean; summary: string },
): Promise<void> {
  const { page } = entry
  await revise(context, tx, author, page, { kind: 'rename', summary, address: to, approvedBy })
  await claimAddress(tx, entry, to, page.id)
  if (!keepRedirect) return
  await tx.insert(redirects).values({ wikiId: page.wikiId, category: page.category, name: page.name, pageId: page.id })
    .onConflictDoUpdate({ target: [redirects.wikiId, redirects.category, redirects.name], set: { pageId: page.id } })
}

/** Brings a deleted page back. The page has to be locked. */
export async function applyUndelete(context: Context, tx: Queries, entry: PageEntry, author: Pick<Actor, 'accountId'>, address: PageName): Promise<void> {
  await revise(context, tx, author, entry.page, { kind: 'undelete', summary: '', address, deletedAt: null })
  await claimAddress(tx, entry, address, entry.page.id)
}

/** Puts a waiting image on the wiki. */
export async function applyImage(context: Context, tx: Queries, change: typeof schema.waitingChanges.$inferSelect, approvedBy: string): Promise<void> {
  const { wikiId, pageId, name, authorId, file: { description, pageWidth, pageHeight, ...image }, storedBytes } = change as typeof change & { file: NonNullable<typeof change.file> }
  const [existing] = await tx.select().from(files).where(and(eq(files.wikiId, wikiId), eq(files.name, name), isNull(files.deletedAt))).for('no key update')
  const taken = () => new Problem('file-exists', `Another image took the name ${name} in the meantime. Decline this one and ask for another name.`, { field: 'name', details: { name, mayReplace: false } })
  if (existing && existing.id !== change.fileId) throw taken()
  const number = (existing?.version ?? 0) + 1
  const at = context.now()
  const [file] = existing
    ? await tx.update(files).set({ version: number, ...(description && { description }) }).where(eq(files.id, existing.id)).returning()
    : await tx.insert(files).values({ wikiId, pageId, name, description, version: number, createdAt: at })
      .onConflictDoNothing({ target: [files.wikiId, files.name], where: isNull(files.deletedAt) }).returning()
  if (!file) throw taken()
  await tx.insert(fileVersions).values({
    ...image, wikiId, fileId: file.id, number, kind: existing ? 'replace' : 'upload', authorId, approvedBy, description: file.description, pageWidth, pageHeight, storedBytes, createdAt: at,
  })
}

/** Joins someone's text with what the page says now. If both changed the same part, the result says so. */
export async function join(heavy: Heavy, base: StoredContent, mine: Content, current: StoredContent): Promise<{ merged: boolean; result: Merge }> {
  if (base.id === current.id || same(base, current) || same(mine, current)) return { merged: false, result: { ok: true, content: plain(mine) } }
  const result = await heavy.merge(plain(base), plain(mine), plain(current))
  return { merged: true, result: result.ok ? { ok: true, content: checkContent(result.content) } : result }
}

export async function conflict(queries: Queries, { page, ...entry }: PageEntry, { parts, title, tags, theme }: Merge & { ok: false }): Promise<Problem> {
  const by = await findRevision(queries, page.id, page.revision)
  return new Problem('conflict', 'Someone else changed the same part of this page. Choose which version to keep.', {
    details: { parts, title, tags, theme: await nameChoice(queries, entry, theme), revision: page.revision, by: authorOf(by!.author) },
  })
}
