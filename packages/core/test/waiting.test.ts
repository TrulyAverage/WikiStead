import { schema } from '@wikistead/db'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { holdPerson } from '../src/access.ts'
import type { Actor, Core, PageView, Role } from '../src/index.ts'
import { appoint, at, cast, content, createWorld, override, problem, tally, textsOf, type World } from './setup.ts'

let world: World
let pages: Core['pages']
let waiting: Core['waiting']
let ana: Actor
let bea: Actor
let mod: Actor
let wikiId: string
beforeEach(async () => {
  world = await createWorld({ approval: true })
  ;({ pages, waiting } = world.core)
  ana = await world.person('ana')
  wikiId = (await world.core.wikis.create(ana, { name: 'Skerry', address: 'skerry', preset: 'members' })).id
  bea = await appoint(world, wikiId, await world.person('bea'), 'member')
  mod = await appoint(world, wikiId, await world.person('mod'), 'moderator')
})
afterEach(() => world.close())

const setApprovals = (approvals: number) => world.db.update(schema.wikis).set({ approvals }).where(eq(schema.wikis.id, wikiId))
const create = (path: string, texts: string | string[] = 'Water', actor: Actor = ana, more = {}) => {
  // Lists show changes in the order of their times, so no two may have the same.
  world.pass({ seconds: 1 })
  return pages.create(actor, wikiId, at(path), content(texts, more))
}
const save = (id: string, base: number, texts: string | string[], actor: Actor = bea, more = {}) => {
  world.pass({ seconds: 1 })
  return pages.save(actor, id, { ...content(texts, more), base })
}
const read = async (path: string, actor: Actor | null = ana, options = {}): Promise<PageView> => {
  const found = await pages.find(actor, wikiId, at(path), options)
  if (found.kind !== 'page') throw new Error(`${path} is ${found.kind}`)
  return found.page
}
const queue = async (actor: Actor = mod, filter = {}) => (await waiting.list(actor, wikiId, filter)).changes
const approveAll = async (actor: Actor = mod) => { for (const { id, version } of await queue(actor)) await waiting.approve(actor, id, { version }) }
const own = (page: PageView) => { const { id, version } = page.waiting.find(({ kind }) => kind === 'edit')!; return { id, version } }

describe('work by newcomers', () => {
  test('waits until three edits are approved', async () => {
    const { id } = await create('tides', 'one')
    expect(await create('bay', 'x', bea)).toMatchObject({ waiting: true })
    expect(await save(id, 1, 'two')).toMatchObject({ waiting: true, changed: true })
    expect((await world.core.wikis.open(bea, wikiId)).standing).toEqual({ waits: true, approved: 0, needed: 3 })
    await approveAll()
    expect((await world.core.wikis.open(bea, wikiId)).standing).toEqual({ waits: true, approved: 2, needed: 3 })
    await save(id, 2, 'three')
    await approveAll()
    expect((await world.core.wikis.open(bea, wikiId)).standing).toEqual({ waits: false, approved: 3, needed: 3 })
    expect(await save(id, 3, 'four')).toMatchObject({ waiting: false, revision: 4 })
    expect(textsOf(await read('tides', null))).toEqual(['four'])
  })

  test('does not wait for trusted members, or if the wiki needs no approval', async () => {
    const tom = await appoint(world, wikiId, await world.person('tom'), 'trusted')
    expect(await create('a', 'x', tom)).toMatchObject({ waiting: false })
    await setApprovals(0)
    expect(await create('b', 'x', bea)).toMatchObject({ waiting: false })
    expect((await world.core.wikis.open(bea, wikiId)).standing).toBeNull()
    expect((await world.core.wikis.open(null, wikiId)).standing).toBeNull()
  })

  test('waits for people who have not joined, and on each wiki', async () => {
    const open = (await world.core.wikis.create(ana, { name: 'Open', address: 'open', preset: 'open' })).id
    const guest = await world.person('guest')
    expect(await pages.create(guest, open, at('a'), content('x'))).toMatchObject({ waiting: true })
    await setApprovals(0)
    for (const name of ['a', 'b', 'c']) await create(name, 'x', bea)
    await setApprovals(3)
    expect(await create('d', 'x', bea)).toMatchObject({ waiting: false })
    expect(await pages.create(bea, open, at('b'), content('x'))).toMatchObject({ waiting: true })
  })

  test('starts over after a revert, unless that was undone', async () => {
    await setApprovals(0)
    for (const name of ['a', 'b', 'c']) await create(name, 'x', bea)
    await setApprovals(3)
    world.pass({ seconds: 1 })
    const [revert] = await world.db.insert(schema.reverts).values({ wikiId, targetId: bea.accountId, actorId: ana.accountId, until: new Date(), createdAt: new Date(Date.now() + 10_000) }).returning()
    expect((await world.core.wikis.open(bea, wikiId)).standing).toMatchObject({ waits: true, approved: 0 })
    await world.db.update(schema.reverts).set({ undoneAt: new Date() }).where(eq(schema.reverts.id, revert!.id))
    expect((await world.core.wikis.open(bea, wikiId)).standing).toMatchObject({ waits: false })
  })

  test('cannot delete, bring back or cut off anything', async () => {
    const { id } = await create('tides')
    const { id: gone } = await create('gone')
    await pages.delete(ana, gone, '')
    await world.core.wikis.updateSettings(ana, wikiId, { ...await world.core.wikis.settings(ana, wikiId), permissions: { ...(await world.core.wikis.settings(ana, wikiId)).permissions, delete: 'member', rename: 'member' } })
    const refused = problem('newcomer', { details: { missing: 3 } })
    await expect(pages.delete(bea, id, '')).rejects.toEqual(refused)
    await expect(pages.undelete(bea, gone)).rejects.toEqual(refused)
    await expect(pages.removeOldAddress(bea, id, at('old'))).rejects.toEqual(refused)
  })

  test('is at most 20 changes at a time', async () => {
    await world.db.update(schema.accounts).set({ createdAt: new Date(0) })
    for (let index = 0; index < 20; index++) {
      if (index === 15) world.pass({ minutes: 11 })
      await create(`p${index}`, 'x', bea)
    }
    await expect(create('more', 'x', bea)).rejects.toEqual(problem('too-many-waiting'))
    const view = await pages.find(bea, wikiId, at('p0'))
    if (view.kind !== 'waiting') throw new Error(view.kind)
    await pages.create(bea, wikiId, at('p0'), { ...content('y'), own: view.change })
  })
})

describe('a waiting change', () => {
  test('is seen by its author and moderators only', async () => {
    const people = await cast(world, wikiId)
    const author = people.member!
    const { id } = await create('tides', 'one', ana, { tags: ['sea'] })
    await create('secret:bay', 'New bay', author, { title: 'Bay title', tags: ['cove'] })
    await save(id, 1, 'two', author, { title: 'Changed title', tags: ['wave'] })
    await world.core.wikis.updateSettings(ana, wikiId, { ...await world.core.wikis.settings(ana, wikiId), permissions: { ...(await world.core.wikis.settings(ana, wikiId)).permissions, rename: 'member' } })
    world.pass({ seconds: 1 })
    await pages.rename(author, id, { to: at('high-tides'), keepRedirect: true, summary: '' })
    const changes = await queue()
    expect(changes.map(({ kind, title, to }) => [kind, title, to?.name])).toEqual([['create', 'Bay title', 'bay'], ['edit', 'Changed title', undefined], ['rename', 'Tides', 'high-tides']])

    for (const [role, person] of Object.entries(people) as [Role, Actor | null][]) {
      const isAuthor = person === author
      const moderates = ['moderator', 'admin', 'owner'].includes(role)
      const seen = JSON.stringify([
        (await world.core.history.changes(person, wikiId, {})).changes, await world.core.history.list(person, id), await pages.list(person, wikiId, {}),
        await pages.tags(person, wikiId), await pages.categories(person, wikiId), [...await pages.existing(person, wikiId, [at('secret:bay'), at('high-tides')])],
        person ? await pages.suggest(person, wikiId, 'bay') : [],
        isAuthor ? null : [await pages.find(person, wikiId, at('tides')), await pages.find(person, wikiId, at('secret:bay')), await pages.find(person, wikiId, at('high-tides')), await pages.markup(person, id)],
      ])
      for (const word of ['Bay title', 'Changed', 'cove', 'wave', 'secret', 'high-tides']) expect([role, seen.includes(word)]).toEqual([role, false])
      if (person) expect([role, (await queue(person)).length]).toEqual([role, isAuthor || moderates ? 3 : 0])
      for (const change of changes) {
        const code = await waiting.read(person, change.id).then(() => 'ok', (error) => error.code)
        expect([role, code]).toEqual([role, isAuthor || moderates ? 'ok' : 'no-change'])
      }
    }

    expect(await pages.find(author, wikiId, at('secret:bay'))).toMatchObject({ kind: 'waiting', change: { title: 'Bay title', tags: ['cove'], address: at('secret:bay') } })
    expect(await read('tides', author)).toMatchObject({ title: 'Changed title', shown: 'waiting', revision: 1, waiting: [{ kind: 'edit', base: 1 }, { kind: 'rename', to: at('high-tides') }] })
    expect(await read('tides', author, { published: true })).toMatchObject({ title: 'Tides', shown: 'published' })
    expect(await pages.markup(author, id)).toBe('two\n')
  })

  test('follows view limits, also for moderators', async () => {
    const { id } = await create('tides')
    await create('staff:plan', 'x', bea)
    await save(id, 1, 'two')
    const [plan, edit] = await queue()
    await override(world, wikiId, { category: 'staff' }, { view: 'admin' })
    await override(world, wikiId, { page: id }, { view: 'admin' })
    expect(await queue()).toEqual([])
    expect(await queue(bea)).toEqual([])
    for (const change of [plan!, edit!]) {
      await expect(waiting.read(mod, change.id)).rejects.toEqual(problem('no-change'))
      await expect(waiting.approve(mod, change.id, { version: 1 })).rejects.toEqual(problem('no-change'))
      await expect(waiting.decline(mod, change.id, { version: 1, reason: '' })).rejects.toEqual(problem('no-change'))
    }
    expect(await queue(ana)).toHaveLength(2)
  })

  test('grows when its author goes on, and learns of conflicts', async () => {
    const { id } = await create('tides', ['one', 'two'])
    await save(id, 1, ['one!', 'two'])
    let page = await read('tides', bea)
    await pages.save(bea, id, { ...content(['one!!', 'two']), base: 1, own: own(page) })
    expect(await queue()).toMatchObject([{ version: 2 }])
    // The tab from before knows nothing of the second text.
    await expect(pages.save(bea, id, { ...content(['other', 'two']), base: 1, own: own(page) })).rejects.toEqual(problem('change-outdated'))
    await expect(save(id, 1, ['other', 'two'])).rejects.toEqual(problem('change-outdated'))
    await save(id, 1, ['one', 'two?'], ana)
    page = await read('tides', bea)
    await pages.save(bea, id, { ...content(['one!!!', 'two']), base: 1, own: own(page) })
    page = await read('tides', bea)
    expect([textsOf(page), page.waiting[0]!.base]).toEqual([['one!!!', 'two?'], 2])
    await save(id, 2, ['ONE', 'two?'], ana)
    await expect(pages.save(bea, id, { ...content(['one!!!!', 'two?']), base: 2, own: own(page) })).rejects.toEqual(problem('conflict'))
  })

  test('can be moved to another address, declined, corrected and withdrawn', async () => {
    await create('bay', 'x', bea)
    const found = await pages.find(bea, wikiId, at('bay'))
    if (found.kind !== 'waiting') throw new Error(found.kind)
    await expect(create('bay', 'y', bea)).rejects.toEqual(problem('waiting-exists'))
    expect(await create('bay', 'x', bea)).toMatchObject({ waiting: true })
    await pages.create(bea, wikiId, at('cove'), { ...content('y'), own: found.change })
    expect((await pages.find(bea, wikiId, at('bay'))).kind).toBe('missing')
    let [change] = await queue()
    expect(change).toMatchObject({ version: 2, to: at('cove') })
    await waiting.decline(mod, change!.id, { version: 2, reason: 'Too short' })
    expect(await queue()).toEqual([])
    expect((await pages.find(bea, wikiId, at('cove'))).kind).toBe('missing')
    ;[change] = await queue(bea, { status: 'declined' })
    expect(change).toMatchObject({ status: 'declined', reason: 'Too short' })
    expect((await waiting.read(bea, change!.id)).content).toMatchObject({ title: 'Tides' })
    await pages.create(bea, wikiId, at('cove'), { ...content('Longer'), own: change! })
    expect(await queue()).toMatchObject([{ status: 'waiting', reason: null, version: 3 }])
    await expect(waiting.withdraw(mod, change!.id)).rejects.toEqual(problem('no-change'))
    await waiting.withdraw(bea, change!.id)
    expect(await world.db.select().from(schema.waitingChanges)).toEqual([])
  })

  test('ends when its author saves directly, or gives the page its old text again', async () => {
    const { id } = await create('tides', 'one')
    await save(id, 1, 'two')
    expect(await pages.save(bea, id, { ...content('one'), base: 1, own: own(await read('tides', bea)) })).toMatchObject({ changed: false, waiting: false })
    expect(await queue()).toEqual([])
    await save(id, 1, 'two')
    await setApprovals(0)
    expect(await pages.save(bea, id, { ...content('three'), base: 1, own: own(await read('tides', bea)) })).toMatchObject({ waiting: false, revision: 2 })
    expect(await queue()).toEqual([])
  })

  test('that is declined is forgotten after 30 days, and with the account at once', async () => {
    const { id } = await create('tides', 'one')
    await create('bay', 'x', bea)
    await save(id, 1, 'two')
    const [bay] = await queue()
    await waiting.decline(mod, bay!.id, { version: 1, reason: '' })
    world.pass({ days: 29 })
    await world.core.cleanUp()
    expect(await queue(mod, { status: 'declined' })).toHaveLength(1)
    world.pass({ days: 2 })
    await world.core.cleanUp()
    expect(await queue(mod, { status: 'declined' })).toHaveLength(0)
    expect(await queue()).toHaveLength(1)
    const { actor } = await world.signIn('bea')
    await world.core.accounts.remove(actor, 'a quiet harbour')
    expect(await world.db.select().from(schema.waitingChanges)).toEqual([])
  })

  test('stays on its own wiki, under the license of the day it is sent', async () => {
    const other = (await world.core.wikis.create(ana, { name: 'Other', address: 'other', preset: 'open' })).id
    const { id } = await create('bay', 'x', bea)
    const { id: elsewhere } = await pages.create(bea, other, at('bay'), { ...content('y'), own: { id, version: 1 } })
    expect(elsewhere).not.toBe(id)
    expect(await queue()).toHaveLength(1)
    await world.db.update(schema.wikis).set({ contentLicense: 'all-rights-reserved' }).where(eq(schema.wikis.id, wikiId))
    await pages.create(bea, wikiId, at('bay'), { ...content('z'), own: { id, version: 1 } })
    const [row] = await world.db.select().from(schema.waitingChanges).where(eq(schema.waitingChanges.id, id))
    expect(row).toMatchObject({ license: 'all-rights-reserved', version: 2 })
  })

  test('on a deleted page takes up no room', async () => {
    const { id } = await create('tides')
    await save(id, 1, 'mine')
    await pages.delete(ana, id, '')
    for (let index = 0; index < 20; index++) {
      if (index === 10) world.pass({ minutes: 11 })
      await create(`p${index}`, 'x', bea)
    }
    expect(await queue()).toHaveLength(20)
  })

  test('does not go through a moderator who is blocked meanwhile', async () => {
    await create('bay', 'x', bea)
    const [change] = await queue()
    await world.db.transaction(async (tx) => {
      await holdPerson(tx, wikiId, mod.accountId, 'judge')
      await expect(waiting.approve(mod, change!.id, { version: 1 })).rejects.toEqual(problem('busy'))
    })
    await waiting.approve(mod, change!.id, { version: 1 })
  })

  test('can be listed whatever the address asks for', async () => {
    await create('bay', 'x', bea)
    const before = '999999999999999_00000000-0000-4000-8000-000000000000'
    expect(await queue(mod, { before })).toHaveLength(1)
    expect(await queue(mod, { person: '\0' })).toEqual([])
    expect((await world.core.history.changes(null, wikiId, { before })).changes).not.toEqual([])
    expect((await world.core.history.changes(null, wikiId, { person: '\0' })).changes).toEqual([])
  })

  test('restores an old version', async () => {
    const { id } = await create('tides', 'one')
    await save(id, 1, 'two', ana)
    expect(await world.core.history.restore(bea, id, 1, { summary: 'Back', base: 2 })).toMatchObject({ waiting: true })
    await expect(world.core.history.restore(bea, id, 1, { summary: 'Back', base: 2 })).rejects.toEqual(problem('waiting-exists'))
    await approveAll()
    expect(textsOf(await read('tides', null))).toEqual(['one'])
  })
})

describe('approving', () => {
  test('gives the text to its author, with the moderator and the license of the day', async () => {
    const { id } = await create('tides', 'one')
    await save(id, 1, 'two', bea, { summary: 'Better' })
    await world.db.update(schema.wikis).set({ contentLicense: 'cc0-1.0' })
    world.pass({ hours: 5 })
    await approveAll()
    const [, revision] = await world.db.select().from(schema.revisions).where(eq(schema.revisions.pageId, id)).orderBy(schema.revisions.number)
    expect(revision).toMatchObject({ authorId: bea.accountId, approvedBy: mod.accountId, kind: 'edit', summary: 'Better' })
    expect(revision!.createdAt.getTime()).toBeGreaterThan(Date.now() + 4 * 3_600_000)
    expect((await read('tides', null)).licenses[0]).toBe('cc-by-sa-4.0')
    expect(await world.db.select().from(schema.moderationLog)).toEqual([expect.objectContaining({ action: 'approved', actorId: mod.accountId, targetId: bea.accountId, details: { kind: 'edit', page: 'tides', pageId: id } })])
  })

  test('merges, and lets the moderator choose where that fails', async () => {
    const { id } = await create('tides', ['one', 'two', 'three'])
    await save(id, 1, ['one!', 'two!', 'three'])
    await save(id, 1, ['one', 'two?', 'three?'], ana)
    const [change] = await queue()
    const { conflict, comparison } = await waiting.read(mod, change!.id)
    // What is taken either way, so that nothing is approved unseen.
    expect(comparison!.rows).toMatchObject([{ kind: 'changed', words: [{ kind: 'same', text: 'one' }, { kind: 'added', text: '!' }] }, { kind: 'same', count: 2 }])
    expect(conflict!.parts.map(({ kind }) => kind)).toEqual(['settled', 'conflict', 'settled'])
    const { id: changeId } = change!
    const approve = (picks?: Parameters<typeof waiting.approve>[2]['picks']) => waiting.approve(mod, changeId, { version: 1, picks })
    await expect(approve()).rejects.toEqual(problem('conflict'))
    await expect(approve({ parts: ['mine'], revision: 1 })).rejects.toEqual(problem('conflict'))
    await expect(approve({ parts: [], revision: 2 })).rejects.toEqual(problem('invalid'))
    await approve({ parts: ['both'], revision: 2 })
    expect(textsOf(await read('tides', null))).toEqual(['one!', 'two!', 'two?', 'three?'])
  })

  test('shows tags and a title that come with a conflict elsewhere', async () => {
    const { id } = await create('tides', ['one', 'two'])
    await save(id, 1, ['one!', 'two'], bea, { title: 'Rubbish', tags: ['rude'] })
    await save(id, 1, ['one?', 'two'], ana)
    const { comparison } = await waiting.read(mod, (await queue())[0]!.id)
    expect(comparison).toMatchObject({ title: { after: 'Rubbish' }, tags: { added: ['rude'] }, rows: [{ kind: 'same' }] })
  })

  test('lets the moderator choose a title', async () => {
    const { id } = await create('tides', 'one')
    await save(id, 1, 'one', bea, { title: 'Hers' })
    await save(id, 1, 'one', ana, { title: 'Mine' })
    const [change] = await queue()
    await expect(waiting.approve(mod, change!.id, { version: 1, picks: { parts: [], revision: 2 } })).rejects.toEqual(problem('invalid'))
    await waiting.approve(mod, change!.id, { version: 1, picks: { title: 'mine', parts: [], revision: 2 } })
    expect((await read('tides', null)).title).toBe('Hers')
  })

  test('happens once, and never for a text the moderator has not seen', async () => {
    const { id } = await create('tides', 'one')
    await save(id, 1, 'two')
    const [change] = await queue()
    await pages.save(bea, id, { ...content('worse'), base: 1, own: own(await read('tides', bea)) })
    await expect(waiting.approve(mod, change!.id, { version: 1 })).rejects.toEqual(problem('change-outdated'))
    await expect(waiting.decline(mod, change!.id, { version: 1, reason: '' })).rejects.toEqual(problem('change-outdated'))
    expect(await tally(4, () => waiting.approve(mod, change!.id, { version: 2 }))).toEqual({ ok: 1, 'no-change': 3 })
    expect((await read('tides', null)).revision).toBe(2)
  })

  test('needs the right to make the change oneself', async () => {
    const { id } = await create('tides', 'one')
    await create('staff:plan', 'x', bea)
    await save(id, 1, 'two')
    await override(world, wikiId, { page: id }, { edit: 'admin' })
    await override(world, wikiId, { category: 'staff' }, { create: 'admin' })
    for (const { id } of await queue()) {
      expect((await waiting.read(mod, id)).mayDecide).toBe(false)
      expect((await waiting.read(ana, id)).mayDecide).toBe(true)
      await expect(waiting.approve(mod, id, { version: 1 })).rejects.toEqual(problem('not-allowed'))
      await expect(waiting.approve(bea, id, { version: 1 })).rejects.toEqual(problem('not-allowed'))
    }
  })

  test('says so when the address was taken or the page is gone', async () => {
    const { id } = await create('tides', 'one')
    await create('bay', 'x', bea)
    await save(id, 1, 'two')
    await create('bay', 'Mine')
    const [bay, edit] = await queue()
    await expect(waiting.approve(mod, bay!.id, { version: 1 })).rejects.toEqual(problem('page-exists'))
    await pages.delete(ana, id, '')
    expect(await queue()).toHaveLength(1)
    await expect(waiting.approve(mod, edit!.id, { version: 1 })).rejects.toEqual(problem('no-change'))
    await pages.undelete(ana, id)
    await waiting.approve(mod, edit!.id, { version: 1 })
  })

  test('moves a page, and asks before other people can read it', async () => {
    await override(world, wikiId, { category: 'staff' }, { view: 'member' })
    const settings = await world.core.wikis.settings(ana, wikiId)
    await world.core.wikis.updateSettings(ana, wikiId, { ...settings, permissions: { ...settings.permissions, rename: 'member' } })
    const { id } = await create('staff:tides', 'one')
    await expect(pages.rename(bea, id, { to: at('tides'), keepRedirect: true, summary: '' })).rejects.toEqual(problem('viewers-change'))
    expect(await pages.rename(bea, id, { to: at('tides'), keepRedirect: true, summary: '', viewers: 'visitor' })).toEqual({ waiting: true })
    const [change] = await queue()
    expect(await waiting.read(mod, change!.id)).toMatchObject({ viewers: { before: 'member', after: 'visitor' }, to: at('tides'), content: null })
    await expect(waiting.approve(mod, change!.id, { version: 1 })).rejects.toEqual(problem('viewers-change'))
    await waiting.approve(mod, change!.id, { version: 1, viewers: 'visitor' })
    expect((await read('tides', null)).id).toBe(id)
    expect((await pages.find(mod, wikiId, at('staff:tides'))).kind).toBe('redirect')
  })

  test('declines everything by one person at once', async () => {
    for (const name of ['a', 'b', 'c']) await create(name, 'x', bea)
    await create('d', 'x', await appoint(world, wikiId, await world.person('dee'), 'member'))
    await expect(waiting.declineAll(bea, wikiId, bea.accountId, 'Spam')).rejects.toEqual(problem('not-allowed'))
    expect(await waiting.declineAll(mod, wikiId, bea.accountId, 'Spam')).toBe(3)
    expect(await queue()).toHaveLength(1)
    expect(await queue(bea, { status: 'declined' })).toMatchObject([{ reason: 'Spam' }, { reason: 'Spam' }, { reason: 'Spam' }])
  })

  test('goes on where a list ended', async () => {
    await world.db.update(schema.accounts).set({ createdAt: new Date(0) })
    const { id } = await create('tides')
    const rows = Array.from({ length: 60 }, (_, index) => ({ wikiId, authorId: bea.accountId, kind: 'create' as const, name: `p${index}`, content: content('x'), createdAt: new Date(1_000_000 + Math.floor(index / 7)) }))
    await world.db.insert(schema.waitingChanges).values(rows)
    const first = await waiting.list(mod, wikiId, {})
    const second = await waiting.list(mod, wikiId, { before: first.next! })
    expect(second.next).toBeNull()
    expect(new Set([...first.changes, ...second.changes].map((change) => change.id)).size).toBe(60)
    expect(id).toBeTruthy()
  })
})

describe('recent changes', () => {
  test('can be filtered by approval, as far as someone may know about it', async () => {
    const people = await cast(world, wikiId)
    const { id } = await create('tides', 'one')
    await save(id, 1, 'two')
    await approveAll()
    await save(id, 2, 'three', people.member!)
    await create('bay', 'x', people.member!)
    const list = async (actor: Actor | null, state?: 'waiting' | 'approved' | 'direct') => {
      const { changes } = await world.core.history.changes(actor, wikiId, { state })
      return changes.flatMap((change) => (change.on === 'waiting' ? [`waiting ${change.title}`] : change.on === 'page' && !['home', 'guide'].includes(change.page.name) ? [`${change.page.name} ${change.number}`] : []))
    }
    for (const [role, person] of Object.entries(people) as [Role, Actor | null][]) {
      const moderates = ['moderator', 'admin', 'owner'].includes(role)
      expect([role, await list(person)]).toEqual([role, ['tides 2', 'tides 1']])
      expect([role, await list(person, 'approved')]).toEqual([role, ['tides 2']])
      expect([role, await list(person, 'direct')]).toEqual([role, ['tides 1']])
      expect([role, await list(person, 'waiting')]).toEqual([role, moderates || role === 'member' ? ['waiting Tides', 'waiting Tides'] : []])
      const { changes } = await world.core.history.changes(person, wikiId, { state: 'approved' })
      expect([role, changes[0]!.on === 'page' && changes[0]!.approvedBy?.name]).toEqual([role, moderates ? 'mod' : undefined])
      expect([role, (await world.core.history.list(person, id)).revisions[0]!.approvedBy?.name]).toEqual([role, moderates ? 'mod' : undefined])
      expect([role, await world.core.moderation.counts(person, wikiId)]).toEqual([role, moderates ? { waiting: 2, reports: 0 } : null])
    }
    await override(world, wikiId, { page: id }, { view: 'admin' })
    expect(await world.core.moderation.counts(mod, wikiId)).toMatchObject({ waiting: 1 })
  })
})
