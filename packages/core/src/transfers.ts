import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import type { Readable } from 'node:stream'
import { Worker } from 'node:worker_threads'
import { type Queries, schema } from '@wikistead/db'
import { and, count, desc, eq, inArray, isNotNull } from 'drizzle-orm'
import { blocked, type Entry, findEntry, findRole, notAllowed, requireActor, requireVerified } from './access.ts'
import { type Actor, type Context, type CoreOptions, DAY, later, type TransferContext, wikiUrl } from './context.ts'
import { discardPaths } from './file-removal.ts'
import { describe, Problem, violatedConstraint } from './problem.ts'
import { checkLine } from './names.ts'
import { PRESETS } from './permissions.ts'
import { checkAttempts, countAttempt, forgetAttempt } from './rate-limits.ts'
import { type Author, authorColumns, authorOf } from './revise.ts'
import { copiesOnDisk, freeSpace, requireSpace } from './room.ts'
import type { Finished, TransferRow } from './transfer-jobs.ts'
import { addWiki, newAddress, newWikiLimit, newWikis, requireCreator, requireRoom } from './wikis.ts'
import type { FromWorker, WorkerSettings } from './transfer-worker.ts'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const { accounts, fileRemovals, transfers, waitingChanges } = schema

const EXPORTS_A_DAY = 3
const RESTORES_A_DAY = 5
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

/** A restore as the person who started it sees it. */
export interface Restore extends Transfer {
  address: string
  name: string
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
    const [found] = await db.select({ row: transfers, account: accounts }).from(transfers).innerJoin(accounts, eq(accounts.id, transfers.accountId)).where(eq(transfers.id, id))
    if (!found || found.account.deletedAt || found.account.suspendedAt) return
    if (kind === 'restore') return announceRestore(found.row, found.account.email)
    if (!found.row.wikiId || status !== 'ready') return
    if (await findRole(db, found.row.wikiId, found.account.id) !== 'owner') return
    await context.mailer.send({
      to: found.account.email,
      subject: `The export of ${found.row.name} is ready`,
      text: `The archive of ${found.row.name} is ready. You can download it for 7 days, or until there is a newer one:\n${new URL(`/-/export/${found.row.address}`, context.baseUrl).href}\n`,
    })
  }

  async function announceRestore({ id, status, name, address }: TransferRow, to: string): Promise<void> {
    await context.mailer.send(status === 'ready' ? {
      to, subject: `${name} is restored`,
      text: `Everything in the archive is now at its new place:\n${wikiUrl(context, address)}\n\nYou are the only member. You can invite the people who belong to the wiki.\n`,
    } : {
      to, subject: `${name} could not be restored`,
      text: `The archive could not be restored, and nothing of it was kept. Read here what went wrong:\n${new URL(`/-/restore/${id}`, context.baseUrl).href}\n`,
    })
  }

  const restoresOf = (accountId: string) => and(eq(transfers.accountId, accountId), eq(transfers.kind, 'restore'))
  const showRestore = (row: Parameters<typeof show>[0]): Restore => ({ ...show(row), address: row.row.address, name: row.row.name })

  /** Checks everything about a restore that can be known without the archive. */
  async function checkRestore(actor: Actor | null, input: { name: string; address: string }): Promise<{ person: Actor; name: string; address: string }> {
    const person = requireCreator(context, actor)
    const name = checkLine('name', input.name, { min: 0, max: 80 })
    const address = newAddress(context, input.address)
    await requireNone(db, person.accountId)
    await requireRoom(context, db, person.accountId, address)
    await checkAttempts(context, restoreLimit(person.accountId))
    await checkAttempts(context, await newWikiLimit(context, person))
    return { person, name, address }
  }
  const restoreLimit = (accountId: string) => ({ key: `restore:${accountId}`, count: RESTORES_A_DAY, period: DAY })
  async function requireNone(queries: Queries, accountId: string): Promise<void> {
    const running = await queries.select({ id: transfers.id }).from(transfers).where(and(restoresOf(accountId), inArray(transfers.status, ['waiting', 'running'])))
    if (running.length > 0) throw new Problem('restore-running', 'You are already restoring a wiki. Wait until that is over.')
  }

  /** The largest archive that can be restored: all images a wiki can have, and the texts. */
  const mostBytes = context.wikiStorage + 2_000_000_000

  return {
    mostBytes,

    /** Throws if someone cannot restore anything now, whatever the archive is. Asked before the form is read. */
    async mayUpload(actor: Actor | null): Promise<void> {
      const { accountId } = requireCreator(context, actor)
      await requireNone(db, accountId)
      await checkAttempts(context, restoreLimit(accountId))
    },

    /** Throws if uploads of this size do not fit on the disk, where each is stored a second time when it is complete. */
    async requireSpaceFor(bytes: number): Promise<void> {
      requireSpace(bytes * await copiesOnDisk(files), await freeSpace(files), 'for this archive')
    },

    /** Throws if someone could not restore a wiki now. Asked before the archive is sent, because that can take long. */
    async mayRestore(actor: Actor | null, input: { name: string; address: string }): Promise<void> {
      await checkRestore(actor, input)
    },

    /** Starts restoring a wiki from the archive in a file. Without a name, it keeps the one in the archive. */
    async restore(actor: Actor | null, input: { name: string; address: string; archive: string }): Promise<Restore> {
      const { person, name, address } = await checkRestore(actor, input)
      const { accountId } = person
      await countAttempt(context, restoreLimit(accountId))
      await countAttempt(context, await newWikiLimit(context, person))
      const id = randomUUID()
      const path = `archives/${id}`
      try {
        await db.insert(fileRemovals).values({ path, dueAt: later(context, DAY) })
        const { size } = await stat(input.archive)
        if (size > mostBytes) throw new Problem('archive-too-large', 'This archive is too large.', { field: 'archive' })
        await files.writeFile(path, input.archive)
        const row = await db.transaction(async (tx) => {
          // Nobody gets in while it is restored, whatever stands here.
          const { joinPolicy, permissions } = PRESETS.private
          const wiki = await addWiki(context, tx, person, { address, name, joinPolicy, permissions, status: 'restoring' })
          await requireNone(tx, accountId)
          const [row] = await tx.insert(transfers).values({ id, kind: 'restore', wikiId: wiki.id, address, name: name || address, accountId, path, bytes: size, createdAt: context.now() }).returning()
          await tx.delete(fileRemovals).where(eq(fileRemovals.path, path))
          return row!
        })
        wake()
        return showRestore({ row, by: { username: person.username, deletedAt: null, importedInto: null, importedName: null } })
      } catch (error) {
        await forgetAttempt(context, newWikis(accountId))
        await db.update(fileRemovals).set({ dueAt: context.now() }).where(eq(fileRemovals.path, path))
        throw error
      }
    },

    /** A restore this person started. */
    async find(actor: Actor | null, id: string): Promise<Restore> {
      const [row] = UUID.test(id) || !actor ? await select().where(and(restoresOf(requireActor(actor).accountId), eq(transfers.id, id))) : []
      if (!row) throw new Problem('no-transfer', 'There is no such restore, or it was too long ago.')
      return showRestore(row)
    },

    /** The restores of a person, the latest first. */
    async restores(actor: Actor | null): Promise<Restore[]> {
      return (await select().where(restoresOf(requireActor(actor).accountId)).orderBy(desc(transfers.createdAt), desc(transfers.id)).limit(LIST_SIZE)).map(showRestore)
    },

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
      return show({ row: added[0]!, by: { username: person.username, deletedAt: null, importedInto: null, importedName: null } })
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
      if (!UUID.test(id)) throw noExport()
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
export async function discardExports(context: TransferContext, tx: Queries, wikiId: string): Promise<void> {
  const gone = await tx.delete(transfers).where(and(eq(transfers.wikiId, wikiId), eq(transfers.kind, 'export'))).returning({ path: transfers.path })
  await discardPaths(context, tx, gone.flatMap(({ path }) => path ?? []))
}

export interface Jobs {
  wake(): void
  close(): Promise<void>
}

/** Runs transfers in a thread of their own, so that they hold nobody up. */
export function startThread({ baseUrl, singleWiki, approveWikis, wikiStorage, files }: CoreOptions, databaseUrl: string, done: (finished: Finished) => void): Jobs {
  const settings: WorkerSettings = {
    databaseUrl, baseUrl: baseUrl.href, singleWiki, approveWikis, wikiStorage, files: files.kind === 's3' ? { ...files, endpoint: files.endpoint.href } : files,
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
