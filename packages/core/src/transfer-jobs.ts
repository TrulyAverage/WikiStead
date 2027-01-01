import { rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { type Queries, schema } from '@wikistead/db'
import { and, eq, inArray, isNotNull, ne, sql } from 'drizzle-orm'
import { runRestore } from './archive/restore.ts'
import { writeArchive } from './archive/write.ts'
import { DAY, later, MINUTE, SECOND, type TransferContext } from './context.ts'
import { discardPaths } from './file-removal.ts'
import { describe, Problem } from './problem.ts'
import { forgetAttempt } from './rate-limits.ts'
import { removeWiki } from './removal.ts'
import { copiesOnDisk, freeSpace, requireSpace } from './room.ts'
import { temporaryFolder } from './temporary.ts'
import { newWikis } from './wikis.ts'

const { fileRemovals, transfers } = schema

export type TransferRow = typeof transfers.$inferSelect

/** After this time without a sign of life, another worker takes over. */
const ABANDONED = 2 * MINUTE
const MOST_ATTEMPTS = 3
/** How long an archive can be downloaded. */
const KEPT = 7 * DAY
/** How long the list shows what happened. */
const LISTED = 30 * DAY

export interface Finished {
  id: string
  kind: TransferRow['kind']
  status: 'ready' | 'failed'
}

export interface JobOptions {
  /** Puts the transfer back in the queue. */
  signal?: AbortSignal
  /** How often to write down the progress. */
  everySeconds?: number
  /** How many bytes fit on the disk. */
  room?: () => Promise<number>
}

export interface Job {
  context: TransferContext
  row: TransferRow
  /** An empty folder that is removed afterwards. */
  folder: string
  signal: AbortSignal
  progress(done: number, total: number): void
  room(): Promise<number>
  /** Runs a transaction that fails if another worker has taken over or this one has to stop. */
  guarded<Result>(run: (tx: Queries) => Promise<Result>): Promise<Result>
}

/** What came out. `settle` runs together with the last step, so that both happen or neither. */
export interface Outcome {
  change: Partial<TransferRow>
  settle?(tx: Queries): Promise<Partial<TransferRow>>
}

/** Stores an archive. Returns what is known about it then. */
async function runExport({ context, row, folder, signal, progress, room }: Job): Promise<Outcome> {
  const { db, files } = context
  const [size] = await db.execute<{ bytes: string }>(sql`select
    (select coalesce(sum(bytes), 0) from (select distinct path, bytes from file_versions where wiki_id = ${row.wikiId}) as images)
    + (select coalesce(sum(pg_column_size(c.*)), 0) from page_contents c join pages p on p.id = c.page_id where p.wiki_id = ${row.wikiId}) * 2 + 10000000 as bytes`)
  requireSpace(Number(size!.bytes) * await copiesOnDisk(files), await room(), 'for this export')
  const file = join(folder, 'archive.zip')
  await writeArchive(context, row.wikiId!, file, { progress, signal })
  // Each attempt has a file of its own. Someone who was replaced may still be writing.
  const path = `archives/${row.id}-${row.attempts}`
  // Listed for removal first, so that nothing stays behind if this ends before the archive is known.
  await db.insert(fileRemovals).values({ path, dueAt: later(context, DAY) }).onConflictDoUpdate({ target: fileRemovals.path, set: { dueAt: later(context, DAY) } })
  await files.writeFile(path, file)
  return { change: { path, bytes: (await stat(file)).size, expiresAt: later(context, KEPT) } }
}

/** Takes the next transfer from the queue and does it. Returns null if there is none, or if it is not finished yet. */
export async function runNext(context: TransferContext, { signal, everySeconds = 5, room = () => freeSpace(context.files) }: JobOptions = {}): Promise<Finished | null> {
  const { db } = context
  const row = await claim(context)
  if (!row) return null
  /** Applies only as long as no other worker has taken over. */
  const isMine = and(eq(transfers.id, row.id), eq(transfers.status, 'running'), eq(transfers.attempts, row.attempts))
  const finish = async ({ change, settle }: Outcome): Promise<Finished | null> => {
    const status = change.status === 'failed' ? 'failed' : 'ready'
    return db.transaction(async (tx) => {
      const changed = await tx.update(transfers).set({ status, finishedAt: context.now(), ...change }).where(isMine).returning({ id: transfers.id })
      if (changed.length === 0) return null
      if (change.path) await tx.delete(fileRemovals).where(eq(fileRemovals.path, change.path))
      if (row.kind === 'export' && status === 'ready') {
        // Only the latest archive is kept. Otherwise one wiki could fill the disk with them.
        const older = await tx.select({ id: transfers.id, path: transfers.path }).from(transfers)
          .where(and(eq(transfers.wikiId, row.wikiId!), eq(transfers.kind, 'export'), ne(transfers.id, row.id), isNotNull(transfers.path))).for('update')
        await tx.update(transfers).set({ path: null }).where(inArray(transfers.id, older.map(({ id }) => id)))
        await discardPaths(context, tx, older.map(({ path }) => path!))
      }
      if (row.kind === 'restore') {
        if (row.path) await discardPaths(context, tx, [row.path])
        const more = status === 'ready' ? await settle?.(tx) : await undoRestore(context, tx, row)
        await tx.update(transfers).set({ path: null, ...more }).where(eq(transfers.id, row.id))
      }
      return { id: row.id, kind: row.kind, status }
    })
  }
  if (row.attempts > MOST_ATTEMPTS) return finish({ change: { status: 'failed', problem: unexpected(), attempts: MOST_ATTEMPTS } })

  const lost = new AbortController()
  let count = { done: 0, total: 0 }
  const watch = setInterval(() => {
    db.update(transfers).set({ ...count, seenAt: context.now() }).where(isMine).returning({ id: transfers.id })
      .then((found) => { if (found.length === 0) lost.abort() }, (error) => console.error('The progress of a transfer could not be saved:', describe(error)))
  }, everySeconds * SECOND)
  const stop = AbortSignal.any([lost.signal, ...(signal ? [signal] : [])])
  const folder = await temporaryFolder('transfer')
  try {
    const guarded: Job['guarded'] = (run) => db.transaction(async (tx) => {
      const held = await tx.select({ id: transfers.id }).from(transfers).where(isMine).for('share')
      if (held.length === 0) lost.abort()
      stop.throwIfAborted()
      return run(tx)
    })
    const job: Job = { context, row, folder, signal: stop, room, guarded, progress: (done, total) => { count = { done, total } } }
    const { change, settle } = await untilStopped(stop, row.kind === 'export' ? runExport(job) : runRestore(job))
    clearInterval(watch)
    return await finish({ change: { ...count, ...change }, settle })
  } catch (error) {
    clearInterval(watch)
    if (lost.signal.aborted) return null
    if (signal?.aborted) {
      await db.update(transfers).set({ status: 'waiting', seenAt: null, done: 0, total: 0, attempts: row.attempts - 1 }).where(isMine)
      return null
    }
    if (error instanceof Problem) {
      const { code, message, details } = error
      return finish({ change: { status: 'failed', problem: { code, message, details } } })
    }
    console.error(`Transfer ${row.id} failed:`, describe(error))
    // It stays as it is otherwise. The next attempt begins once this one counts as abandoned.
    return row.attempts < MOST_ATTEMPTS ? null : finish({ change: { status: 'failed', problem: unexpected() } })
  } finally {
    clearInterval(watch)
    await rm(folder, { recursive: true, force: true })
  }
}

/** Takes back everything a restore has done. The person can then try again with the same address. */
async function undoRestore(context: TransferContext, tx: Queries, { wikiId, accountId }: TransferRow): Promise<Partial<TransferRow>> {
  if (wikiId) await removeWiki(context, tx, wikiId, ({ status }) => status === 'restoring')
  if (accountId) await forgetAttempt({ ...context, db: tx as TransferContext['db'] }, newWikis(accountId))
  return {}
}

async function claim({ db, now }: TransferContext): Promise<TransferRow | null> {
  const at = now()
  const abandoned = new Date(at.getTime() - ABANDONED).toISOString()
  const [row] = await db.update(transfers).set({ status: 'running', attempts: sql`${transfers.attempts} + 1`, seenAt: at, done: 0, total: 0 })
    .where(eq(transfers.id, sql`(select id from transfers where status = 'waiting' or (status = 'running' and seen_at < ${abandoned}) order by created_at, id limit 1 for update skip locked)`)).returning()
  return row ?? null
}

const unexpected = () => ({ code: 'transfer-failed', message: 'This did not work because of an error on our side. Try again later, or tell the people who run this website.', details: {} })

/** Waits for work, or throws as soon as it has to stop. */
function untilStopped<Result>(signal: AbortSignal, work: Promise<Result>): Promise<Result> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason)
    if (signal.aborted) stop()
    signal.addEventListener('abort', stop, { once: true })
    work.then(resolve, reject)
  })
}

/** Removes archives whose time is over, and forgets transfers after a while. */
export async function forgetTransfers(context: TransferContext): Promise<void> {
  const now = context.now().toISOString()
  await context.db.execute(sql`with gone as (update transfers t set path = null from (select id, path from transfers where kind = 'export' and path is not null and expires_at <= ${now} for update) old where t.id = old.id returning old.path)
    insert into file_removals (path, due_at) select path, ${now}::timestamptz from gone on conflict do nothing`)
  await context.db.execute(sql`delete from transfers where path is null and finished_at <= ${later(context, -LISTED).toISOString()}`)
}
