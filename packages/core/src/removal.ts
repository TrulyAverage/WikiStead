import { type Queries, schema } from '@wikistead/db'
import { and, eq, isNotNull, lte } from 'drizzle-orm'
import { type WikiRow, writeLog } from './access.ts'
import { type Context, DAY, type TransferContext } from './context.ts'
import { discardFiles } from './file-removal.ts'
import { describe } from './problem.ts'
import { discardExports } from './transfers.ts'
import { discardChanges } from './waiting.ts'

const { elements, files, themes, waitingChanges, wikis } = schema

/** How long a deleted wiki can still be brought back. */
export const DELETED_FOR = 14 * DAY

/**
 * Removes a wiki for good, with everything that belongs to it. Stored data is only listed here. It goes once the
 * transaction is through, so that nothing is lost if that fails. Returns null if the wiki is gone or `which` says no.
 */
export async function removeWiki(context: TransferContext, tx: Queries, wikiId: string, which: (wiki: WikiRow) => boolean = () => true): Promise<WikiRow | null> {
  const [wiki] = await tx.select().from(wikis).where(eq(wikis.id, wikiId)).for('update') as WikiRow[]
  if (!wiki || !which(wiki)) return null
  await discardFiles(context, tx, eq(files.wikiId, wikiId))
  await discardChanges(context, tx, eq(waitingChanges.wikiId, wikiId))
  // What is known about a failed restore stays, so that the person can read what went wrong.
  await discardExports(context, tx, wikiId)
  // Before the authors from an archive, who go with the wiki.
  await tx.delete(elements).where(eq(elements.wikiId, wikiId))
  await tx.delete(themes).where(eq(themes.wikiId, wikiId))
  await tx.delete(wikis).where(eq(wikis.id, wikiId))
  return wiki
}

/** Removes wikis whose time is over. */
export async function removeDeletedWikis(context: Context): Promise<void> {
  const isDue = and(eq(wikis.status, 'deleted'), isNotNull(wikis.deleteAt), lte(wikis.deleteAt, context.now()))
  for (const { id } of await context.db.select({ id: wikis.id }).from(wikis).where(isDue).limit(20)) {
    try {
      await context.db.transaction(async (tx) => {
        const wiki = await removeWiki(context, tx, id, ({ status, deleteAt }) => status === 'deleted' && deleteAt !== null && deleteAt <= context.now())
        if (wiki) await writeLog(tx, { wikiId: null, actor: null, action: 'wiki-removed', details: { wiki: wiki.address, name: wiki.name }, at: context.now() })
      })
    } catch (error) {
      // One that cannot be removed must not keep the others.
      console.error('A deleted wiki could not be removed:', describe(error))
    }
  }
}
