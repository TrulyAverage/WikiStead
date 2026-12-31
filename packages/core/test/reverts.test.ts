import sharp from 'sharp'
import { schema } from '@wikistead/db'
import { asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { holdPerson } from '../src/access.ts'
import type { Actor, Core } from '../src/index.ts'
import { appoint, at, cast, content, createWorld, override, PASSWORD, problem, type World } from './setup.ts'

let world: World
let core: Core
let ana: Actor
let fen: Actor
let mod: Actor
let wikiId: string
const EVER: { since: Date | null; until: Date | null } = { since: null, until: null }
beforeEach(async () => {
  world = await createWorld()
  core = world.core
  ana = await world.person('ana')
  wikiId = (await core.wikis.create(ana, { name: 'Skerry', address: 'skerry', preset: 'members' })).id
  fen = await appoint(world, wikiId, await world.person('fen'), 'trusted')
  mod = await appoint(world, wikiId, await world.person('mod'), 'moderator')
  await world.db.execute(`update wikis set permissions = permissions || '{"delete": "trusted", "rename": "trusted"}'`)
  await world.db.execute(`update accounts set created_at = created_at - interval '1 year'`)
})
afterEach(() => world.close())

const tick = () => world.pass({ seconds: 1 })
const create = async (path: string, text = 'one', actor: Actor = ana, more = {}) => { tick(); return (await core.pages.create(actor, wikiId, at(path), content(text, more))).id }
const save = async (id: string, text: string, actor: Actor = fen, more = {}) => {
  tick()
  const [page] = await world.db.select().from(schema.pages).where(eq(schema.pages.id, id))
  await core.pages.save(actor, id, { ...content(text, more), base: page!.revision })
}
const rename = async (id: string, to: string, actor: Actor = fen, keepRedirect = true) => { tick(); await core.pages.rename(actor, id, { to: at(to), keepRedirect, summary: '' }) }
const remove = async (id: string, actor: Actor = fen) => { tick(); await core.pages.delete(actor, id, '') }
const dot = (background: string) => sharp({ create: { width: 8, height: 8, channels: 3, background } }).png().toBuffer()
const upload = async (name: string, colour: string, actor: Actor = ana, more = {}) => {
  tick()
  return (await core.files.upload(actor, wikiId, { pageId: null, name, description: colour, data: await dot(colour), replace: false, ...more })).id
}

/** Everything readers could tell apart: what is at which address, and which images show what. */
async function look(): Promise<unknown> {
  const { pages, pageContents, files, fileVersions, waitingChanges } = schema
  const live = await world.db.select({ page: pages, content: pageContents }).from(pages).innerJoin(pageContents, eq(pageContents.id, pages.contentId)).orderBy(asc(pages.id))
  const images = await world.db.select({ file: files, version: fileVersions }).from(files).innerJoin(fileVersions, eq(fileVersions.fileId, files.id)).orderBy(asc(files.id), asc(fileVersions.number))
  const waiting = await world.db.select().from(waitingChanges).where(eq(waitingChanges.status, 'waiting')).orderBy(asc(waitingChanges.id))
  return {
    pages: live.filter(({ page }) => !page.deletedAt).map(({ page, content }) => [page.id, page.category, page.name, content.title, content.tags, content.document]),
    images: images.filter(({ file, version }) => !file.deletedAt && version.number === file.version).map(({ file, version }) => [file.id, file.name, file.description, version.path, version.description]),
    waiting: waiting.map(({ id }) => id),
  }
}
const preview = (actor: Actor = mod, range = EVER) => core.reverts.preview(actor, wikiId, fen.accountId, range)
const revert = async (actor: Actor = mod, input = {}) => { tick(); return (await core.reverts.revert(actor, wikiId, fen.accountId, { ...EVER, ...input })).id }
const undo = async (id: string, actor: Actor = mod, unblock = false) => { tick(); return core.reverts.undo(actor, id, { unblock }) }
const names = (items: { title: string; reason?: string }[]) => items.map(({ title, reason }) => (reason ? `${title}: ${reason}` : title)).sort()

/** Lets `act` happen, then reverts it, undoes that and reverts again, comparing everything each time. */
async function everyWay(act: () => Promise<unknown>, counts: object) {
  const before = await look()
  await act()
  const after = await look()
  const shown = await preview()
  expect(shown).toMatchObject({ left: [], hidden: false, counts })
  const id = await revert()
  expect(await look()).toEqual(before)
  expect((await core.reverts.read(mod, id)).reverted).toHaveLength(shown.reverted.length)
  expect((await preview()).reverted).toEqual([])
  expect(await undo(id)).toEqual({ left: 0 })
  expect(await look()).toEqual(after)
  await revert()
  expect(await look()).toEqual(before)
}

describe('reverting, undoing and reverting again', () => {
  test('edits and tags', async () => {
    const [tides, bay] = [await create('tides'), await create('guide:bay', 'one', ana, { tags: ['sea'] })]
    await everyWay(async () => {
      await save(tides, 'rubbish')
      await save(tides, 'more rubbish', fen, { title: 'Rubbish' })
      await save(bay, 'one', fen, { tags: ['rubbish'] })
    }, { edits: 3, pages: 0 })
  })

  test('new pages', async () => {
    await everyWay(async () => { await save(await create('spam', 'x', fen), 'y'); await create('eggs', 'x', fen) }, { pages: 2, edits: 1 })
  })

  test('new addresses, with and without the old one leading on', async () => {
    const [a, b, c] = [await create('a'), await create('b'), await create('c')]
    await everyWay(async () => {
      await rename(a, 'away')
      await rename(b, 'a2', fen, false)
      await rename(c, 'b', fen, false)
      await create('c', 'spam', fen)
    }, { renames: 3, pages: 1 })
    expect(await core.pages.find(null, wikiId, at('a'))).toMatchObject({ kind: 'page', page: { id: a } })
  })

  test('deletions and pages brought back', async () => {
    const [a, b] = [await create('a'), await create('b')]
    await remove(b, ana)
    await everyWay(async () => { await remove(a); await core.pages.undelete(fen, b); await save(b, 'spam') }, { deletions: 1, edits: 1 })
  })

  test('images', async () => {
    const [a, b, c] = [await upload('a.png', 'red'), await upload('b.png', 'green'), await upload('c.png', 'blue')]
    await core.files.delete(ana, c)
    await everyWay(async () => {
      await upload('a.png', 'black', fen, { replace: true })
      await core.files.delete(fen, b)
      await core.files.undelete(fen, c)
      await upload('d.png', 'white', fen)
    }, { images: 4 })
    void a
  })

  test('waiting changes', async () => {
    await world.db.update(schema.wikis).set({ approvals: 3 })
    await appoint(world, wikiId, fen, 'member')
    const tides = await create('tides')
    const before = await look()
    await save(tides, 'rubbish')
    await upload('d.png', 'white', fen)
    const after = await look()
    expect(await preview()).toMatchObject({ reverted: [], waiting: 2 })
    const id = await revert()
    expect(await look()).toEqual(before)
    expect(await core.reverts.read(mod, id)).toMatchObject({ waiting: 2 })
    // What they send in the meantime stays, and the old version of it stays declined.
    await save(tides, 'new rubbish')
    expect(await undo(id)).toEqual({ left: 1 })
    expect((await look() as { waiting: string[] }).waiting).toHaveLength((after as { waiting: string[] }).waiting.length)
  })
})

describe('what a revert leaves', () => {
  test('pages others changed since, and only the range asked for', async () => {
    const [a, b, c] = [await create('a', 'x', ana, { title: 'A' }), await create('b', 'x', ana, { title: 'B' }), await create('c', 'x', ana, { title: 'C' })]
    await save(a, 'rubbish', fen, { title: 'A' })
    await save(a, 'better', ana, { title: 'A' })
    await save(b, 'rubbish', fen, { title: 'B' })
    world.pass({ hours: 2 })
    await save(c, 'rubbish', fen, { title: 'C' })
    const since = new Date(Date.parse((await core.history.list(ana, c)).revisions[0]!.at.toISOString()) - 60_000)
    expect(names((await preview(mod, { since, until: null })).reverted)).toEqual(['C'])
    const all = await preview()
    expect(names(all.reverted)).toEqual(['B', 'C'])
    expect(names(all.left)).toEqual(['A: changed-since'])
    expect(all.reverted.find(({ title }) => title === 'B')).toMatchObject({ on: 'page', address: 'b', what: 'edit', link: { from: 1, to: 2 } })
    await core.reverts.revert(mod, wikiId, fen.accountId, { since, until: null })
    expect(names((await preview()).reverted)).toEqual(['B'])
  })

  test('pages whose address someone else took', async () => {
    const a = await create('a', 'x', ana, { title: 'A' })
    await rename(a, 'b', fen, false)
    await create('a', 'mine', ana, { title: 'Other' })
    expect(names((await preview()).left)).toEqual(['A: address-taken'])
    const id = await revert()
    expect(names((await core.reverts.read(mod, id)).left)).toEqual(['A: address-taken'])
    expect(await core.pages.find(null, wikiId, at('b'))).toMatchObject({ kind: 'page' })
  })

  test('texts a moderator hid', async () => {
    const a = await create('a', 'secret', ana, { title: 'A' })
    await save(a, 'rubbish', fen, { title: 'A' })
    await core.history.hide(mod, a, 1, { content: true, summary: false, reason: 'x' })
    expect(names((await preview()).left)).toEqual(['A: hidden-version'])
    const b = await create('b', 'x', ana, { title: 'B' })
    await save(b, 'secret', fen, { title: 'B' })
    const id = await revert()
    await core.history.hide(mod, b, 2, { content: true, summary: false, reason: 'x' })
    expect(await undo(id)).toEqual({ left: 1 })
    expect(names((await core.reverts.read(mod, id)).notUndone)).toEqual(['B: hidden-version'])
  })

  test('every address someone gave a page', async () => {
    const id = await create('tides', 'x', ana)
    await rename(id, 'old-tides', ana)
    await rename(id, 'tides', ana)
    const list = async () => (await core.pages.oldAddresses(ana, id)).map(({ name }) => name).sort()
    expect(await list()).toEqual(['old-tides'])
    for (const name of ['rude-name', 'other-name', 'third']) await rename(id, name)
    const damaged = await list()
    const revertId = await revert()
    expect(await list()).toEqual(['old-tides'])
    await undo(revertId)
    expect(await list()).toEqual(damaged)
    await revert()
    expect(await list()).toEqual(['old-tides'])
  })

  test('new pages and images, by a moderator who may not delete', async () => {
    await create('spam', 'x', fen)
    await upload('spam.png', 'red', fen)
    await world.db.execute(`update wikis set permissions = permissions || '{"delete": "admin"}'`)
    const id = await revert()
    expect(await core.reverts.read(mod, id)).toMatchObject({ hidden: false, mayUndo: true, reverted: [{ deleted: true }, { deleted: true }] })
    expect(await undo(id)).toEqual({ left: 0 })
    expect((await core.pages.find(null, wikiId, at('spam'))).kind).toBe('page')
    expect(await look()).toMatchObject({ images: [{}] })
  })

  test('pages the moderator may not open, without naming them', async () => {
    const [a, b] = [await create('a', 'x', ana, { title: 'A' }), await create('b', 'x', ana, { title: 'B' })]
    await save(a, 'rubbish', fen, { title: 'A' })
    await save(b, 'rubbish', fen, { title: 'B' })
    await override(world, wikiId, { page: a }, { view: 'admin' })
    const shown = await preview()
    expect(names(shown.reverted)).toEqual(['B'])
    expect(shown.hidden).toBe(true)
    expect(shown.counts.edits).toBe(1)
    await revert()
    expect(await preview(ana)).toMatchObject({ hidden: false, counts: { edits: 1 } })
    const whole = await revert(ana)
    expect(await core.reverts.read(mod, whole)).toMatchObject({ reverted: [], hidden: true })
    await expect(undo(whole)).rejects.toEqual(problem('not-allowed'))
    expect(await undo(whole, ana)).toEqual({ left: 0 })
  })

  test('nothing else at an undo, except pages changed since', async () => {
    const [a, b] = [await create('a', 'x', ana, { title: 'A' }), await create('b', 'x', ana, { title: 'B' })]
    await save(a, 'rubbish', fen, { title: 'A' })
    await save(b, 'rubbish', fen, { title: 'B' })
    const id = await revert()
    await save(a, 'better', ana, { title: 'A' })
    expect(await undo(id)).toEqual({ left: 1 })
    expect(names((await core.reverts.read(mod, id)).notUndone)).toEqual(['A: changed-since'])
    await expect(undo(id)).rejects.toEqual(problem('already-undone'))
  })
})

describe('reverting', () => {
  test('includes approved work, and a deleted account', async () => {
    const [a, b] = [await create('a'), await create('b')]
    await save(b, 'rubbish')
    await world.db.update(schema.wikis).set({ approvals: 3 })
    await appoint(world, wikiId, fen, 'member')
    await save(a, 'rubbish')
    const [change] = (await core.waiting.list(mod, wikiId, {})).changes
    await core.waiting.approve(mod, change!.id, change!)
    await core.accounts.remove(fen, PASSWORD)
    expect(await preview()).toMatchObject({ counts: { edits: 2 } })
    await revert()
    expect(await preview()).toMatchObject({ reverted: [], left: [] })
  })

  test('works after a page was removed forever', async () => {
    const a = await create('a', 'x', fen)
    const id = await revert()
    await core.pages.removeForever(ana, a)
    expect(await core.reverts.read(mod, id)).toMatchObject({ reverted: [] })
    expect(await undo(id)).toEqual({ left: 0 })
  })

  test('is for people above the person', async () => {
    const people = await cast(world, wikiId)
    const id = await revert()
    for (const [role, person] of Object.entries(people)) {
      const ok = ['moderator', 'admin', 'owner'].includes(role)
      for (const run of [() => core.reverts.preview(person, wikiId, fen.accountId, EVER), () => core.reverts.read(person, id), () => core.reverts.list(person, wikiId, fen.accountId)]) {
        if (ok) await run()
        else await expect(run(), role).rejects.toEqual(problem(person ? 'not-allowed' : 'signed-out'))
      }
    }
    for (const target of [people.moderator!, people.admin!, mod]) await expect(core.reverts.revert(mod, wikiId, target.accountId, EVER)).rejects.toEqual(problem('not-allowed'))
    await expect(core.reverts.read(mod, wikiId)).rejects.toEqual(problem('no-revert'))
    await expect(core.reverts.preview(mod, wikiId, fen.accountId, { since: new Date(2e12), until: new Date(1e12) })).rejects.toEqual(problem('invalid', { field: 'until' }))
  })

  test('blocks in the same step, and an undo can lift that', async () => {
    const a = await create('a')
    await save(a, 'rubbish')
    const id = await revert(mod, { block: { reason: 'Spam', until: null } })
    await expect(save(a, 'again')).rejects.toEqual(problem('blocked'))
    expect(await core.reverts.list(mod, wikiId, fen.accountId)).toMatchObject([{ id, by: { name: 'mod' }, undone: null }])
    await undo(id, mod, true)
    await save(a, 'again')
    const log = await world.db.select().from(schema.moderationLog).orderBy(asc(schema.moderationLog.id))
    expect(log.map(({ action }) => action).filter((action) => /revert|block/.test(action))).toEqual(expect.arrayContaining(['reverted', 'blocked', 'revert-undone', 'unblocked']))
  })

  test('keeps nobody waiting while the person sends one change after the other', async () => {
    const id = await create('tides')
    await world.db.transaction(async (tx) => {
      await holdPerson(tx, wikiId, fen.accountId, 'judge')
      const results = await Promise.allSettled(Array.from({ length: 5 }, () => core.pages.save(fen, id, { ...content('x'), base: 1 })))
      for (const result of results) expect(result).toMatchObject({ status: 'rejected', reason: { code: 'busy' } })
    })
  }, 3000)

  test('waits for an image that is being replaced', async () => {
    const id = await upload('a.png', 'teal')
    let sent: Promise<unknown>
    await world.db.transaction(async (tx) => {
      await tx.select().from(schema.files).where(eq(schema.files.id, id)).for('no key update')
      sent = upload('a.png', 'red', fen, { replace: true })
      await expect.poll(async () => (await world.db.execute(`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`)).length).toBe(1)
      await tx.select().from(schema.wikis).where(eq(schema.wikis.id, wikiId)).for('no key update')
    })
    await sent!
  })

  test('lets nothing slip through while the person goes on saving', async () => {
    const ids = await Promise.all(Array.from({ length: 10 }, (_, index) => core.pages.create(ana, wikiId, at(`p${index}`), content('good', { title: `P${index}` })).then(({ id }) => id)))
    const saves = Array.from({ length: 50 }, async (_, index) => {
      await new Promise((resolve) => setTimeout(resolve, index * 4))
      await core.pages.save(fen, ids[index % 10]!, { ...content(`rubbish ${index}`, { title: `P${index % 10}` }), base: 1 }).catch(() => {})
    })
    await new Promise((resolve) => setTimeout(resolve, 60))
    const { id } = await core.reverts.revert(mod, wikiId, fen.accountId, { ...EVER, block: { reason: 'Spam', until: null } })
    const right = await look()
    await Promise.all(saves)
    expect(await look()).toEqual(right)
    const { left } = await core.reverts.read(mod, id)
    expect(left).toEqual([])
    for (const page of ids) expect((await core.pages.markup(ana, page)).trim()).toBe('good')
  })
})
