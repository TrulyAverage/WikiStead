import { type Queries, schema } from '@wikistead/db'
import { eq, inArray, lte, type SQL } from 'drizzle-orm'
import type { Context, TransferContext } from './context.ts'

const { fileRemovals, files, fileVersions } = schema

export const copyPath = (path: string) => `${path}-page`

/** Marks the stored data of files for removal. Call this in the transaction that deletes their rows. */
export async function discardFiles(context: TransferContext, queries: Queries, which: SQL): Promise<void> {
  const rows = await queries.selectDistinct({ path: fileVersions.path }).from(fileVersions)
    .innerJoin(files, eq(files.id, fileVersions.fileId)).where(which)
  await discardPaths(context, queries, rows.flatMap(({ path }) => [path, copyPath(path)]))
}

/** Lists stored data for removal. */
export async function discardPaths(context: TransferContext, queries: Queries, paths: string[]): Promise<void> {
  const values = paths.map((path) => ({ path, dueAt: context.now() }))
  for (let start = 0; start < values.length; start += 1000) await queries.insert(fileRemovals).values(values.slice(start, start + 1000)).onConflictDoNothing()
}

/** Removes stored data that is due. */
export async function removeDiscarded(context: Context): Promise<void> {
  const due = await context.db.select().from(fileRemovals).where(lte(fileRemovals.dueAt, context.now())).limit(1000)
  for (const { path } of due) await context.files.remove(path)
  if (due.length > 0) await context.db.delete(fileRemovals).where(inArray(fileRemovals.path, due.map(({ path }) => path)))
}
