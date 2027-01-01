import { execFileSync } from 'node:child_process'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buffer } from 'node:stream/consumers'
import { schema } from '@wikistead/db'
import { eq, sql } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Actor, Core } from '../src/index.ts'
import { runNext } from '../src/transfer-jobs.ts'
import { build, type Place } from './calls.ts'
import { appoint, cast, createWorld, PASSWORD, problem, type World } from './setup.ts'

// Other tests make temporary folders at the same time.
const usual = process.env.TMPDIR
beforeAll(async () => { process.env.TMPDIR = await mkdtemp(join(tmpdir(), 'wikistead-exports-test-')) })
afterAll(async () => {
  await rm(process.env.TMPDIR!, { recursive: true })
  if (usual === undefined) delete process.env.TMPDIR
  else process.env.TMPDIR = usual
})

let world: World
let core: Core
let ana: Actor
let chief: Actor
let place: Place
beforeEach(async () => {
  world = await createWorld()
  core = world.core
  ana = await world.person('ana')
  chief = { ...await world.person('chief'), operator: true }
  place = await build(world, ana)
})
afterEach(() => world.close())

const { transfers, wikis } = schema
const rows = () => world.db.select().from(transfers)
const temporary = async () => (await readdir(tmpdir())).filter((name) => name.startsWith('wikistead-transfer-'))
const code = (work: Promise<unknown>) => work.then(() => 'ok', (error) => error.code ?? String(error))
/** Exports the wiki to the end. */
async function make(actor = ana): Promise<string> {
  const { id } = await core.transfers.export(actor, place.wikiId)
  expect(await runNext(world.context)).toMatchObject({ id, status: 'ready' })
  return id
}

describe('who may export, see the list and download', () => {
  const STATES = { active: { status: 'active' }, pending: { status: 'pending' }, suspended: { status: 'suspended', suspendedReason: 'x' }, deleted: { status: 'deleted', deleteAt: new Date(Date.now() + 1e9) }, restoring: { status: 'restoring' }, refused: { exportRefusedAt: new Date(), exportRefusedReason: 'Under review' } } as const

  test.each(Object.keys(STATES) as (keyof typeof STATES)[])('on a wiki that is %s', async (state) => {
    const id = await make()
    const people: Record<string, Actor | null> = { ...await cast(world, place.wikiId), operator: chief }
    people.blocked = await appoint(world, place.wikiId, await world.person('blocked'), 'owner')
    await world.db.insert(schema.blocks).values({ wikiId: place.wikiId, accountId: people.blocked.accountId, reason: 'x', blockedBy: ana.accountId })
    people.former = await appoint(world, place.wikiId, await world.person('former'), 'owner')
    await core.transfers.list(people.former, place.wikiId)
    await core.members.setRole(ana, place.wikiId, people.former.accountId, 'admin')
    people.suspended = await appoint(world, place.wikiId, await world.person('suspended'), 'owner')
    await core.operator.suspendAccount(chief, people.suspended.accountId, 'x')
    await world.db.update(wikis).set(STATES[state]).where(eq(wikis.id, place.wikiId))
    await world.db.execute(sql`delete from rate_limits`)
    for (const [who, actor] of Object.entries(people)) {
      const [may, mayOpen] = who === 'owner' ? ['ok', 'ok'] : who === 'visitor' ? ['signed-out', 'signed-out'] : who === 'suspended' ? ['account-suspended', 'account-suspended'] : who === 'blocked' ? ['blocked', 'no-export'] : ['not-allowed', 'no-export']
      const closed = state === 'restoring' ? 'wiki-restoring' : null
      expect(await code(core.transfers.list(actor, place.wikiId)), `list as ${who}`).toBe(may === 'ok' ? closed ?? 'ok' : may)
      const opened = core.transfers.open(actor, id)
      expect(await code(opened), `open as ${who}`).toBe(mayOpen === 'ok' ? (closed || state === 'refused' ? 'no-export' : 'ok') : mayOpen)
      await opened.then(({ stream }) => stream.destroy(), () => {})
      const exported = await code(core.transfers.export(actor, place.wikiId))
      expect(exported, `export as ${who}`).toBe(may === 'ok' ? closed ?? (state === 'refused' ? 'export-refused' : 'ok') : may)
    }
  })

  test('an archive of another wiki is not there', async () => {
    const id = await make()
    const bea = await world.person('bea')
    await core.wikis.create(bea, { name: 'B', address: 'harrow', preset: 'open' })
    for (const which of [id, '00000000-0000-4000-8000-000000000000', 'x']) await expect(core.transfers.open(bea, which)).rejects.toEqual(problem('no-export'))
  })
})

describe('an export', () => {
  test('is listed from the start to the download', async () => {
    const { id } = await core.transfers.export(ana, place.wikiId)
    expect(await core.transfers.list(ana, place.wikiId)).toEqual({
      transfers: [{ id, kind: 'export', status: 'waiting', done: 0, total: 0, bytes: null, problem: null, by: { name: 'ana', username: 'ana', deleted: false, imported: false }, at: world.context.now(), expiresAt: null, available: false }], waiting: 0, refused: null,
    })
    await expect(core.transfers.export(ana, place.wikiId)).rejects.toEqual(problem('export-running'))
    await expect(core.transfers.open(ana, id)).rejects.toEqual(problem('no-export'))
    await runNext(world.context)
    const [found] = (await core.transfers.list(ana, place.wikiId)).transfers
    expect(found).toMatchObject({ status: 'ready', available: true, expiresAt: new Date(world.context.now().getTime() + 7 * 86_400_000) })
    expect(found!.done).toBe(found!.total)
    const { stream, bytes, name } = await core.transfers.open(ana, id)
    const data = await buffer(stream)
    expect(data.length).toBe(bytes)
    expect(bytes).toBe(found!.bytes)
    expect(name).toBe(`skerry-${world.context.now().toISOString().slice(0, 10)}.zip`)
    const half = await core.transfers.open(ana, id, { start: 100, end: 199 })
    expect((await buffer(half.stream)).equals(data.subarray(100, 200))).toBe(true)
    const file = join(await mkdtemp(join(tmpdir(), 'wikistead-x-')), 'a.zip')
    await writeFile(file, data)
    expect(execFileSync('unzip', ['-t', file]).toString()).toContain('No errors')
    expect(await temporary()).toEqual([])
    expect(await world.db.select().from(schema.fileRemovals)).toEqual([])
  })

  test('can be started three times a day', async () => {
    for (let time = 0; time < 3; time++) await make()
    await expect(core.transfers.export(ana, place.wikiId)).rejects.toEqual(problem('too-many-attempts'))
    world.pass({ days: 1, minutes: 1 })
    await make()
  })

  test('starts once, however many ask at the same moment', async () => {
    const results = await Promise.all(Array.from({ length: 6 }, () => code(core.transfers.export(ana, place.wikiId))))
    expect(results.filter((result) => result === 'ok')).toHaveLength(1)
    expect(await rows()).toHaveLength(1)
  })

  test('says how many changes wait and are left out', async () => {
    await world.db.update(wikis).set({ approvals: 3 })
    await core.pages.create(place.member, place.wikiId, { category: '', name: 'waits' }, { title: 'x', tags: [], theme: null, summary: '', document: { version: 1, children: [] } })
    expect((await core.transfers.list(ana, place.wikiId)).waiting).toBe(1)
  })

  test('is gone after 7 days', async () => {
    const files = await world.storedFiles()
    const id = await make()
    expect(await world.storedFiles()).toBe(files + 1)
    world.pass({ days: 6, hours: 23 })
    await core.cleanUp()
    expect(await world.storedFiles()).toBe(files + 1)
    world.pass({ hours: 2 })
    await expect(core.transfers.open(ana, id)).rejects.toEqual(problem('no-export'))
    await core.cleanUp()
    expect(await world.storedFiles()).toBe(files)
    expect((await core.transfers.list(ana, place.wikiId)).transfers).toMatchObject([{ id, status: 'ready', available: false }])
    world.pass({ days: 30 })
    await core.cleanUp()
    expect(await rows()).toEqual([])
  })

  test('takes the place of the one before it', async () => {
    const files = await world.storedFiles()
    const first = await make()
    world.pass({ minutes: 1 })
    const second = await make()
    await expect(core.transfers.open(ana, first)).rejects.toEqual(problem('no-export'))
    await core.transfers.open(ana, second).then(({ stream }) => stream.destroy())
    await core.cleanUp()
    expect(await world.storedFiles()).toBe(files + 1)
    expect((await core.transfers.list(ana, place.wikiId)).transfers).toMatchObject([{ id: second, available: true }, { id: first, status: 'ready', available: false }])
  })

  test('is gone together with its wiki', async () => {
    await make()
    await core.wikis.delete(ana, place.wikiId, { address: 'skerry', password: PASSWORD })
    world.pass({ days: 3 })
    await make()
    world.pass({ days: 12 })
    await core.cleanUp()
    expect(await world.storedFiles()).toBe(0)
    expect(await rows()).toEqual([])
  })

  test('leaves nothing if its wiki goes while it runs', async () => {
    await core.transfers.export(ana, place.wikiId)
    const files = { ...world.context.files, writeFile: async (path: string, source: string) => {
      await core.operator.deleteWiki(chief, place.wikiId, { reason: 'x', now: true })
      await world.context.files.writeFile(path, source)
    } }
    expect(await runNext({ ...world.context, files })).toBeNull()
    world.pass({ days: 2 })
    await core.cleanUp()
    expect(await world.storedFiles()).toBe(0)
  })
})

describe('an operator', () => {
  test('can refuse exports, which takes the archives away', async () => {
    const files = await world.storedFiles()
    const id = await make()
    await core.transfers.export(ana, place.wikiId)
    await expect(core.operator.refuseExport(ana, place.wikiId, 'x')).rejects.toEqual(problem('not-allowed'))
    await expect(core.operator.refuseExport(chief, place.wikiId, ' ')).rejects.toEqual(problem('invalid', { field: 'reason' }))
    await core.operator.refuseExport(chief, place.wikiId, 'Contains private letters')
    expect(await core.transfers.list(ana, place.wikiId)).toEqual({ transfers: [], waiting: 0, refused: 'Contains private letters' })
    await expect(core.transfers.open(ana, id)).rejects.toEqual(problem('no-export'))
    await expect(core.transfers.export(ana, place.wikiId)).rejects.toEqual(problem('export-refused', { details: { reason: 'Contains private letters' } }))
    expect(await runNext(world.context)).toBeNull()
    await core.cleanUp()
    expect(await world.storedFiles()).toBe(files)
    expect(await core.operator.findWiki(chief, 'skerry')).toMatchObject({ exportRefused: { reason: 'Contains private letters' } })
    world.pass({ seconds: 1 })
    await core.operator.allowExport(chief, place.wikiId)
    expect(await core.operator.findWiki(chief, 'skerry')).toMatchObject({ exportRefused: null })
    world.pass({ days: 2 })
    await make()
    expect((await core.operator.log(chief, {})).entries.map(({ action }) => action)).toEqual(['export-allowed', 'export-refused'])
  })

  test('stops one that runs', async () => {
    const { id } = await core.transfers.export(ana, place.wikiId)
    const files = { ...world.context.files, read: async (path: string) => {
      await core.operator.refuseExport(chief, place.wikiId, 'x')
      return world.context.files.read(path)
    } }
    expect(await runNext({ ...world.context, files })).toBeNull()
    await expect(core.transfers.open(ana, id)).rejects.toEqual(problem('no-export'))
    world.pass({ days: 2 })
    await core.cleanUp()
    expect(await world.storedFiles()).toBe((await world.db.select().from(schema.fileVersions)).length)
  })
})

test('an export that starts while an operator refuses them does not stay', async () => {
  for (let round = 0; round < 15; round++) {
    await world.db.execute(sql`delete from rate_limits`)
    await Promise.all([code(core.transfers.export(ana, place.wikiId)), core.operator.refuseExport(chief, place.wikiId, 'x')])
    expect(await rows()).toEqual([])
    await core.operator.allowExport(chief, place.wikiId)
  }
})

describe('the queue', () => {
  /** Files that stop at the first image until they are let go. */
  function held() {
    let reached!: () => void
    let go!: () => void
    const arrived = new Promise<void>((resolve) => { reached = resolve })
    const gate = new Promise<void>((resolve) => { go = resolve })
    const read = async (path: string) => { reached(); await gate; return world.context.files.read(path) }
    return { arrived, go: () => go(), context: { ...world.context, files: { ...world.context.files, read } } }
  }

  test('gives each transfer to one worker, the oldest first', async () => {
    const ids: string[] = []
    for (let index = 0; index < 4; index++) {
      const wiki = await core.wikis.create(chief, { name: 'W', address: `wiki-${index}`, preset: 'open' })
      world.pass({ seconds: 1 })
      ids.push((await core.transfers.export(chief, wiki.id)).id)
    }
    expect(await runNext(world.context)).toMatchObject({ id: ids[0] })
    const results = await Promise.all(Array.from({ length: 6 }, () => runNext(world.context)))
    expect(results.flatMap((result) => result?.id ?? []).sort()).toEqual(ids.slice(1).sort())
  })

  test('takes over what was abandoned, and the first worker then stops', async () => {
    const { id } = await core.transfers.export(ana, place.wikiId)
    const first = held()
    const running = runNext(first.context)
    await first.arrived
    expect(await runNext(world.context)).toBeNull()
    world.pass({ minutes: 2, seconds: 1 })
    expect(await runNext(world.context)).toMatchObject({ id, status: 'ready' })
    first.go()
    expect(await running).toBeNull()
    expect(await rows()).toMatchObject([{ status: 'ready', attempts: 2 }])
    const { stream } = await core.transfers.open(ana, id)
    expect((await buffer(stream)).length).toBe((await rows())[0]!.bytes)
  })

  test('is not taken from a worker that is still at it', async () => {
    await core.transfers.export(ana, place.wikiId)
    const slow = held()
    const running = runNext(slow.context, { everySeconds: 0.05 })
    await slow.arrived
    world.pass({ minutes: 5 })
    await vi.waitFor(async () => expect((await rows())[0]!.seenAt).toEqual(world.context.now()))
    expect(await runNext(world.context)).toBeNull()
    slow.go()
    expect(await running).toMatchObject({ status: 'ready' })
  })

  test('tries three times after unexpected errors, and no more', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    await core.transfers.export(ana, place.wikiId)
    const broken = { ...world.context, files: { ...world.context.files, writeFile: async () => { throw new Error('The disk is on fire') } } }
    for (let attempt = 1; attempt <= 3; attempt++) {
      const result = await runNext(broken)
      expect(result).toEqual(attempt < 3 ? null : { id: expect.any(String), kind: 'export', status: 'failed' })
      expect(await runNext(broken)).toBeNull()
      world.pass({ minutes: 3 })
    }
    expect(quiet).toHaveBeenCalledTimes(3)
    quiet.mockRestore()
    const [failed] = (await core.transfers.list(ana, place.wikiId)).transfers
    expect(failed).toMatchObject({ status: 'failed', problem: { code: 'transfer-failed' } })
    expect(JSON.stringify(failed)).not.toContain('fire')
    expect(await temporary()).toEqual([])
    world.pass({ days: 2 })
    await make()
  })

  test('gives up on one whose third worker disappeared', async () => {
    await core.transfers.export(ana, place.wikiId)
    await world.db.update(transfers).set({ status: 'running', attempts: 3, seenAt: world.context.now() })
    world.pass({ minutes: 3 })
    expect(await runNext(world.context)).toMatchObject({ status: 'failed' })
  })

  test('does not try again what cannot work', async () => {
    await core.transfers.export(ana, place.wikiId)
    const [version] = await world.db.select().from(schema.fileVersions)
    await world.context.files.remove(version!.path)
    expect(await runNext(world.context)).toMatchObject({ status: 'failed' })
    expect((await rows())[0]!.problem).toMatchObject({ code: 'image-missing' })
  })

  test('does not start without enough room', async () => {
    await core.transfers.export(ana, place.wikiId)
    expect(await runNext(world.context, { room: async () => 1000 })).toMatchObject({ status: 'failed' })
    expect((await rows())[0]!.problem).toMatchObject({ code: 'no-room' })
  })

  test('needs room for two copies if archives are stored on the same disk, and never takes the last of it', async () => {
    const { files } = world.context
    const room = async () => 1_015_000_000
    await core.transfers.export(ana, place.wikiId)
    expect(await runNext({ ...world.context, files: { ...files, free: async () => 1e12 } }, { room })).toMatchObject({ status: 'failed' })
    await core.transfers.export(ana, place.wikiId)
    expect(await runNext({ ...world.context, files: { ...files, free: async () => null } }, { room })).toMatchObject({ status: 'ready' })
    await core.transfers.export(ana, place.wikiId)
    expect(await runNext({ ...world.context, files: { ...files, free: async () => 900_000_000 } })).toMatchObject({ status: 'failed' })
  })

  test('gets back what was running when the server stops', async () => {
    const { id } = await core.transfers.export(ana, place.wikiId)
    const stop = new AbortController()
    const slow = held()
    const running = runNext(slow.context, { signal: stop.signal })
    await slow.arrived
    stop.abort()
    expect(await running).toBeNull()
    expect(await rows()).toMatchObject([{ status: 'waiting', attempts: 0, seenAt: null }])
    expect(await temporary()).toEqual([])
    slow.go()
    expect(await runNext(world.context)).toMatchObject({ id, status: 'ready' })
  })
})

describe('the thread', () => {
  test('works through the queue and sends a mail without a link to the archive', async () => {
    core.startJobs(world.databaseUrl)
    const { id } = await core.transfers.export(ana, place.wikiId)
    await vi.waitFor(() => world.lastMail('ana@example.org').subject.includes('ready') || Promise.reject(new Error('not yet')), { timeout: 15_000 })
    const mail = world.lastMail('ana@example.org')
    expect(mail.text).toContain('https://wikistead.example/-/export/skerry')
    expect(mail.text).not.toContain(id)
    const { stream, bytes } = await core.transfers.open(ana, id)
    expect((await buffer(stream)).length).toBe(bytes)
  })

  test('sends no mail to someone who no longer owns the wiki', async () => {
    const bea = await appoint(world, place.wikiId, await world.person('bea'), 'owner')
    await core.transfers.export(ana, place.wikiId)
    await core.members.setRole(bea, place.wikiId, ana.accountId, 'member')
    core.startJobs(world.databaseUrl)
    await vi.waitFor(async () => expect((await rows())[0]!.status).toBe('ready'), { timeout: 15_000 })
    await core.close()
    await core.settled()
    expect(world.mails.filter(({ subject }) => subject.includes('ready'))).toEqual([])
  })
})
