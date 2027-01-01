import type { Readable } from 'node:stream'
import { Worker } from 'node:worker_threads'
import { type Queries, schema } from '@wikistead/db'
import { and, count, desc, eq, inArray, isNotNull } from 'drizzle-orm'
import { blocked, type Entry, findEntry, findRole, notAllowed, requireActor, requireVerified } from './access.ts'
import { type Actor, type Context, type CoreOptions, DAY } from './context.ts'
import { discardPaths } from './file-removal.ts'
import { describe, Problem, violatedConstraint } from './problem.ts'
import { countAttempt } from './rate-limits.ts'
import { type Author, authorColumns, authorOf } from './revise.ts'
import type { Finished, TransferRow } from './transfer-jobs.ts'
import type { FromWorker, WorkerSettings } from './transfer-worker.ts'

const { accounts, transfers, waitingChanges } = schema

const EXPORTS_A_DAY = 3
const LIST_SIZE = 20
/** How long stopping may take before the thread is ended. Whatever it did is then taken up again later. */
const PATIENCE = 5000

export interface Transfer {
  id: string
  kind: TransferRow['kind']
  status: TransferRow['status']
  done: number
  total: number
  bytes: number | null
  problem: TransferRow['problem']
  /** Who asked for it. Null if nobody knows any more. */
  by: Author | null
  at: Date
  expiresAt: Date | null
  /** Whether there is an archive to download. */
  available: boolean
}

const noExport = () => new Problem('no-export', 'There is no such export, or it is no longer there.')

export function createTransfers(context: Context) {
  const { db, files } = context
  let wake = () => {}

  /** Lets owners in whatever state their wiki is in, because they may always take its content with them. */
  async function requireOwner(queries: Queries, actor: Actor | null, wikiId: string, lock = false): Promise<Entry> {
    requireActor(actor)
    const entry = await findEntry(queries, actor, wikiId, { lock })
    if (entry.block) throw blocked(entry.block)
    if (entry.role !== 'owner') throw notAllowed('Only an owner can do this.')
    if (entry.wiki.status === 'restoring') throw new Problem('wiki-restoring', 'This wiki is still being restored.')
    return entry
  }

  const select = () => db.select({ row: transfers, by: authorColumns }).from(transfers).leftJoin(accounts, eq(accounts.id, transfers.accountId))
  const show = ({ row, by }: { row: TransferRow; by: Parameters<typeof authorOf>[0] | null }): Transfer => {
    const { id, kind, status, done, total, bytes, problem, createdAt, expiresAt, path } = row
    return { id, kind, status, done, total, bytes, problem, by: by && authorOf(by), at: createdAt, expiresAt, available: kind === 'export' && path !== null && expiresAt! > context.now() }
  }

  /** Tells whoever asked for an export that it is there, if they may still have it. */
  async function announce({ id, kind, status }: Finished): Promise<void> {
    if (kind !== 'export' || status !== 'ready') return
    const [found] = await db.select({ row: transfers, account: accounts }).from(transfers).innerJoin(accounts, eq(accounts.id, transfers.accountId)).where(eq(transfers.id, id))
    if (!found?.row.wikiId || found.account.deletedAt || found.account.suspendedAt) return
    if (await findRole(db, found.row.wikiId, found.account.id) !== 'owner') return
    await context.mailer.send({
      to: found.account.email,
      subject: `The export of ${found.row.name} is ready`,
      text: `The archive of ${found.row.name} is ready. You can download it for 7 days:\n${new URL(`/-/export/${found.row.address}`, context.baseUrl).href}\n`,
    })
  }

  return {
    /** Asks for an archive of the whole wiki. */
    async export(actor: Actor | null, wikiId: string): Promise<Transfer> {
      const check = async (queries: Queries, lock = false) => {
        const { wiki } = await requireOwner(queries, actor, wikiId, lock)
        if (!wiki.exportRefusedAt) return wiki
        throw new Problem('export-refused', `The people who run this website do not allow exports of this wiki. Reason: ${wiki.exportRefusedReason}`, { details: { reason: wiki.exportRefusedReason } })
      }
      await check(db)
      const person = requireVerified(actor)
      const running = () => new Problem('export-running', 'An export of this wiki is already on its way.')
      const found = await db.select({ id: transfers.id }).from(transfers).where(and(eq(transfers.wikiId, wikiId), inArray(transfers.status, ['waiting', 'running'])))
      if (found.length > 0) throw running()
      await countAttempt(context, { key: `export:${wikiId}`, count: EXPORTS_A_DAY, period: DAY })
      const added = await db.transaction(async (tx) => {
        const wiki = await check(tx, true)
        return tx.insert(transfers).values({ kind: 'export', wikiId, address: wiki.address, name: wiki.name, accountId: person.accountId, createdAt: context.now() }).returning()
      }).catch((error) => { throw violatedConstraint(error) === 'transfers_one_at_a_time' ? running() : error })
      wake()
      return show({ row: added[0]!, by: { username: person.username, deletedAt: null } })
    },

    /** Exports of a wiki, the latest first. `waiting` is how many changes wait for approval and are left out. */
    async list(actor: Actor | null, wikiId: string): Promise<{ transfers: Transfer[]; waiting: number; refused: string | null }> {
      const { wiki } = await requireOwner(db, actor, wikiId)
      const rows = await select().where(and(eq(transfers.wikiId, wikiId), eq(transfers.kind, 'export'))).orderBy(desc(transfers.createdAt), desc(transfers.id)).limit(LIST_SIZE)
      const [waiting] = await db.select({ count: count() }).from(waitingChanges).where(and(eq(waitingChanges.wikiId, wikiId), eq(waitingChanges.status, 'waiting')))
      return { transfers: rows.map(show), waiting: waiting!.count, refused: wiki.exportRefusedAt && wiki.exportRefusedReason }
    },

    /** Opens an archive for downloading. Whether the person still owns the wiki is checked every time. */
    async open(actor: Actor | null, id: string, range?: { start: number; end: number }): Promise<{ stream: Readable; bytes: number; name: string }> {
      requireActor(actor)
      if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) throw noExport()
      const [row] = await db.select().from(transfers).where(and(eq(transfers.id, id), eq(transfers.kind, 'export'), eq(transfers.status, 'ready'), isNotNull(transfers.path)))
      if (!row?.wikiId || row.expiresAt! <= context.now()) throw noExport()
      const { wiki, role } = await findEntry(db, actor, row.wikiId)
      if (role !== 'owner' || wiki.status === 'restoring' || wiki.exportRefusedAt) throw noExport()
      const stream = await files.read(row.path!, range)
      return { stream, bytes: row.bytes!, name: `${row.address}-${row.createdAt.toISOString().slice(0, 10)}.zip` }
    },

    announce,
    /** Called when there is something new to do. */
    onWake(callback: () => void) { wake = callback },
  }
}

/** Takes away every archive of a wiki and ends the export that runs, if there is one. */
export async function discardExports(context: Context, tx: Queries, wikiId: string): Promise<void> {
  const gone = await tx.delete(transfers).where(and(eq(transfers.wikiId, wikiId), eq(transfers.kind, 'export'))).returning({ path: transfers.path })
  await discardPaths(context, tx, gone.flatMap(({ path }) => path ?? []))
}

export interface Jobs {
  wake(): void
  close(): Promise<void>
}

/** Runs transfers in a thread of their own, so that they hold nobody up. */
export function startThread({ baseUrl, singleWiki, uploadLimit, wikiStorage, files }: CoreOptions, databaseUrl: string, done: (finished: Finished) => void): Jobs {
  const settings: WorkerSettings = {
    databaseUrl, baseUrl: baseUrl.href, singleWiki, uploadLimit, wikiStorage, files: files.kind === 's3' ? { ...files, endpoint: files.endpoint.href } : files,
  }
  let worker: Worker
  let closing = false
  let restart: NodeJS.Timeout | undefined

  function start(): void {
    worker = new Worker(new URL('./transfer-worker.ts', import.meta.url), { workerData: settings, resourceLimits: { maxOldGenerationSizeMb: 512 } })
    worker.on('message', (message: FromWorker) => { if (message !== 'stopped') done(message.finished) })
    worker.on('error', (error) => console.error('The thread for exports and restores ended:', describe(error)))
    worker.on('exit', () => { if (!closing) restart = setTimeout(start, 5000).unref() })
    worker.unref()
  }
  start()

  return {
    wake: () => worker.postMessage('wake'),
    async close() {
      if (closing) return
      closing = true
      clearTimeout(restart)
      if (worker.threadId === -1) return
      const ended = new Promise<void>((resolve) => worker.once('exit', () => resolve()))
      worker.ref()
      worker.postMessage('stop')
      const timer = setTimeout(() => void worker.terminate(), PATIENCE)
      await ended
      clearTimeout(timer)
    },
  }
}
