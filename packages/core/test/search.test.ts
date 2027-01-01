import { monitorEventLoopDelay } from 'node:perf_hooks'
import { schema } from '@wikistead/db'
import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { Actor, Core } from '../src/index.ts'
import { fillWords } from '../src/search.ts'
import { appoint, at, cast, content, createWorld, override, paragraph, problem, tally, type World } from './setup.ts'

let world: World
let core: Core
let ana: Actor
let wikiId: string
beforeEach(async () => {
  world = await createWorld()
  core = world.core
  ana = await world.person('ana')
  wikiId = (await core.wikis.create(ana, { name: 'Skerry', address: 'skerry', preset: 'open' })).id
})
afterEach(() => world.close())

const ip = '10.1.1.1'
const find = (text: string, actor: Actor | null = ana, more: { category?: string; page?: number } = {}) => core.search.find(actor, wikiId, { text, ip, ...more })
const names = async (text: string, actor: Actor | null = ana) => (await find(text, actor)).results.map(({ page }) => (page.category ? `${page.category}:${page.name}` : page.name)).sort()
const create = async (path: string, text: string, more = {}, actor = ana) => (await core.pages.create(actor, wikiId, at(path), content(text, more))).id

describe('search', () => {
  test('puts titles first, then tags, then text', async () => {
    await create('text', 'A lighthouse stands here. '.repeat(3), { title: 'Somewhere' })
    await create('tag', 'x', { title: 'Rocks', tags: ['lighthouse'] })
    await create('title', 'x', { title: 'The lighthouse' })
    const { results, total, pages } = await find('Lighthouse')
    expect(results.map(({ page }) => page.name)).toEqual(['title', 'tag', 'text'])
    expect([total, pages]).toEqual([3, 1])
    expect(results[0]).toEqual({ page: { id: expect.any(String), category: '', name: 'title' }, title: [{ text: 'The ', match: false }, { text: 'lighthouse', match: true }], excerpt: [{ text: 'x', match: false }], tags: [] })
    expect(results[2]!.excerpt[1]).toEqual({ text: 'lighthouse', match: true })
  })

  test('reads every part of a page that has words', async () => {
    await core.pages.create(ana, wikiId, at('parts'), {
      title: 'Parts', tags: [], theme: null, summary: '', document: { version: 1, children: [
        { type: 'paragraph', children: [{ type: 'text', text: 'beforehand' }, { type: 'footnote', children: [{ type: 'text', text: 'annotated' }] }, { type: 'text', text: 'afterwards' }] },
        { type: 'collapsible', settings: { title: 'Concealed' }, children: [paragraph('innermost')] },
        { type: 'image', settings: { file: 'boat.png', alt: 'Dinghy' } },
      ] },
    })
    for (const word of ['beforehand', 'annotated', 'afterwards', 'concealed', 'innermost', 'dinghy']) expect(await names(word), word).toEqual(['parts'])
    expect(await names('beforehandannotated')).toEqual([])
  })

  test('needs every word, and one that can be searched for', async () => {
    await create('one', 'tides and boats')
    await create('two', 'tides')
    expect(await names('tides boats')).toEqual(['one'])
    expect(await names('boat tid')).toEqual(['one'])
    for (const text of ['', ' ', '&!']) expect(await find(text)).toEqual({ results: [], total: 0, pages: 0 })
  })

  test('shows 20 results a page, and 10 pages', async () => {
    for (let index = 0; index < 23; index++) await create(`p${index}`, 'gannet')
    expect(await find('gannet')).toMatchObject({ total: 23, pages: 2 })
    const [first, second, third] = [await find('gannet'), await find('gannet', ana, { page: 2 }), await find('gannet', ana, { page: 3 })]
    expect([first.results.length, second.results.length, third.results.length]).toEqual([20, 3, 0])
    expect(new Set([...first.results, ...second.results].map(({ page }) => page.id)).size).toBe(23)
    for (const page of [0, -1, 1.5, NaN, 11, 1e9]) await find('gannet', ana, { page })
  })

  test('can keep to a category', async () => {
    await create('tides', 'gannet')
    await create('guide:tides', 'gannet')
    const inside = async (category: string) => (await find('gannet', ana, { category })).results.map(({ page }) => page.category)
    expect(await inside('guide')).toEqual(['guide'])
    expect(await inside('')).toEqual([''])
    expect(await inside('nothing')).toEqual([])
  })

  test('is limited for a person, and for a network without an account', async () => {
    expect(await tally(62, () => find('x'))).toEqual({ ok: 60, 'too-many-attempts': 2 })
    expect(await tally(62, () => find('x', null))).toEqual({ ok: 60, 'too-many-attempts': 2 })
    await core.search.find(null, wikiId, { text: 'x', ip: '10.1.1.2' })
  })

  test('finds only what someone may read, as the list does', async () => {
    const people = await cast(world, wikiId)
    await create('open', 'secretword')
    await override(world, wikiId, { page: await create('limited', 'secretword') }, { view: 'trusted' })
    await create('staff:notes', 'secretword')
    await override(world, wikiId, { category: 'staff' }, { view: 'moderator' })
    await core.pages.delete(ana, await create('gone', 'secretword'), '')
    await core.pages.save(ana, await create('old', 'secretword'), { ...content('now different'), base: 1 })
    await world.db.update(schema.wikis).set({ approvals: 3 })
    await create('waiting', 'secretword', {}, people.member!)
    for (const [role, person] of Object.entries(people)) {
      const listed = (await core.pages.list(person, wikiId, {})).pages.map(({ category, name }) => (category ? `${category}:${name}` : name)).filter((name) => ['open', 'limited', 'staff:notes', 'gone', 'waiting'].includes(name)).sort()
      expect(await names('secretword', person), role).toEqual(listed)
      expect((await find('secretword', person)).total, role).toBe(listed.length)
    }
    expect(await names('secretword', people.visitor)).toEqual(['open'])
    expect(await names('secretword', people.owner)).toEqual(['limited', 'open', 'staff:notes'])
  })
})

describe('the index', () => {
  test('follows every change', async () => {
    const id = await create('tides', 'alpha')
    expect(await names('alpha')).toEqual(['tides'])
    await core.pages.save(ana, id, { ...content('beta'), base: 1 })
    expect([await names('alpha'), await names('beta')]).toEqual([[], ['tides']])
    await core.pages.rename(ana, id, { to: at('ebb'), keepRedirect: true, summary: '' })
    expect(await names('beta')).toEqual(['ebb'])
    await core.pages.delete(ana, id, '')
    expect(await names('beta')).toEqual([])
    await core.pages.undelete(ana, id)
    expect(await names('beta')).toEqual(['ebb'])
    const { page } = await core.pages.find(ana, wikiId, at('ebb')) as { page: { revision: number } }
    await core.history.restore(ana, id, 1, { summary: '', base: page.revision })
    expect([await names('alpha'), await names('beta')]).toEqual([['ebb'], []])
  })

  test('follows approved changes, and starter pages', async () => {
    expect((await find('page')).total).toBeGreaterThan(0)
    const bea = await appoint(world, wikiId, await world.person('bea'), 'member')
    await world.db.update(schema.wikis).set({ approvals: 3 })
    await core.pages.create(bea, wikiId, at('new'), content('gamma'))
    const [row] = await world.db.select().from(schema.waitingChanges)
    expect(await names('gamma')).toEqual([])
    await core.waiting.approve(ana, row!.id, { version: row!.version })
    expect(await names('gamma')).toEqual(['new'])
  })

  test('follows reverts, and undoing them', async () => {
    const bea = await appoint(world, wikiId, await world.person('bea'), 'member')
    const id = await create('tides', 'alpha')
    world.pass({ seconds: 1 })
    await core.pages.save(bea, id, { ...content('rubbish'), base: 1 })
    world.pass({ seconds: 1 })
    const { id: revertId } = await core.reverts.revert(ana, wikiId, bea.accountId, { since: null, until: null })
    await core.settled()
    expect([await names('alpha'), await names('rubbish')]).toEqual([['tides'], []])
    world.pass({ seconds: 1 })
    await core.reverts.undo(ana, revertId, { unblock: false })
    await core.settled()
    expect([await names('alpha'), await names('rubbish')]).toEqual([[], ['tides']])
  })

  test('is completed when entries are missing or out of date', async () => {
    for (let index = 0; index < 130; index++) await create(`p${index}`, 'alpha')
    await world.db.delete(schema.pageWords)
    expect((await find('alpha')).total).toBe(0)
    await Promise.all([core.search.fill(), core.search.fill()])
    expect((await find('alpha')).total).toBe(130)
    await world.db.update(schema.pageWords).set({ contentId: sql`gen_random_uuid()` })
    expect((await find('alpha')).total).toBe(0)
    await core.cleanUp()
    expect((await find('alpha')).total).toBe(130)
  })

  test('leaves a wiki that is being restored to whoever restores it', async () => {
    const pages = await world.db.$count(schema.pages)
    await world.db.delete(schema.pageWords)
    await world.db.update(schema.wikis).set({ status: 'restoring' })
    await core.cleanUp()
    expect(await world.db.$count(schema.pageWords)).toBe(0)
    await fillWords(world.context, wikiId)
    expect(await world.db.$count(schema.pageWords)).toBe(pages)
  })

  test('does not hold up everyone else while it is completed', async () => {
    const words = Array.from({ length: 60_000 }, (_, index) => (index * 7919).toString(36)).join(' ')
    for (let index = 0; index < 60; index++) await create(`p${index}`, 'alpha')
    await world.db.update(schema.pageContents).set({ document: content(words).document })
    await world.db.delete(schema.pageWords)
    const delay = monitorEventLoopDelay({ resolution: 5 })
    const start = performance.now()
    delay.enable()
    await core.search.fill()
    delay.disable()
    expect(delay.max / 1e6).toBeLessThan((performance.now() - start) / 5)
    expect(await world.db.$count(schema.pageWords)).toBe(await world.db.$count(schema.pages))
  })

  test('is not held up by someone changing a page, and never keeps old words', async () => {
    const id = await create('tides', 'alpha')
    await world.db.delete(schema.pageWords)
    await world.db.transaction(async (tx) => {
      await tx.select().from(schema.pages).where(eq(schema.pages.id, id)).for('no key update')
      await core.search.fill()
    })
    await Promise.all([core.search.fill(), core.pages.save(ana, id, { ...content('beta'), base: 1 }), core.search.fill()])
    expect([await names('alpha'), await names('beta')]).toEqual([[], ['tides']])
  })
})

test('a private wiki cannot be searched by others', async () => {
  const { id } = await core.wikis.create(ana, { name: 'Hidden', address: 'hidden', preset: 'private' })
  await expect(core.search.find(null, id, { text: 'x', ip })).rejects.toEqual(problem('private'))
})
