import { schema } from '@wikistead/db'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { Actor } from '../src/index.ts'
import { appoint, at, content, createWorld, override, problem, textsOf, type World } from './setup.ts'

let world: World
let ana: Actor
let bea: Actor
let wikiId: string
beforeEach(async () => {
  world = await createWorld()
  history = world.core.history
  ana = await world.person('ana')
  wikiId = (await world.core.wikis.create(ana, { name: 'Skerry', address: 'skerry', preset: 'members' })).id
  bea = await appoint(world, wikiId, await world.person('bea'), 'member')
})
afterEach(() => world.close())

/** A page with one revision for each text. */
async function write(path: string, texts: string[], more: Parameters<typeof content>[1] = {}, actor = ana): Promise<string> {
  world.pass({ seconds: 1 })
  const { id } = await world.core.pages.create(actor, wikiId, at(path), content(texts[0]!, { summary: `Save ${texts[0]}`, ...more }))
  for (const [index, text] of texts.slice(1).entries()) {
    world.pass({ seconds: 1 })
    await world.core.pages.save(actor, id, { ...content(text, { summary: `Save ${text}`, ...more }), base: index + 1 })
  }
  return id
}
let history: World['core']['history']
const everyChange = async (actor: Actor | null, filter = {}) => (await history.changes(actor, wikiId, filter)).changes.filter((change) => change.on === 'page')

describe('history', () => {
  test('lists every save, newest first', async () => {
    const id = await write('tides', ['one', 'two'])
    expect(await history.list(null, id)).toMatchObject({ more: false, revisions: [
      { number: 2, kind: 'edit', summary: 'Save two', author: { name: 'ana' }, address: { category: '', name: 'tides' }, contentHidden: false },
      { number: 1, kind: 'create', summary: 'Save one' },
    ] })
  })

  test('comes in parts of 50', async () => {
    const id = await write('tides', Array.from({ length: 53 }, (_, index) => `v${index + 1}`))
    const first = await history.list(ana, id)
    expect(first.revisions.map(({ number }) => number)).toEqual(Array.from({ length: 50 }, (_, index) => 53 - index))
    expect(first.more).toBe(true)
    expect(await history.list(ana, id, 4)).toMatchObject({ more: false, revisions: [{ number: 3 }, { number: 2 }, { number: 1 }] })
  })

  test('shows and compares old versions', async () => {
    const id = await write('tides', ['high water', 'low water'])
    expect(textsOf(await history.read(null, id, 1))).toEqual(['high water'])
    const words = async (from: number, to: number) => (await history.compare(null, id, from, to)).rows[0]
    expect(await words(1, 2)).toMatchObject({ words: [{ kind: 'removed', text: 'high' }, { kind: 'added', text: 'low' }, { kind: 'same', text: ' water' }] })
    expect(await words(2, 1)).toMatchObject({ words: [{ kind: 'removed', text: 'low' }, { kind: 'added', text: 'high' }, { kind: 'same', text: ' water' }] })
    for (const number of [0, 3, 1.5]) await expect(history.read(ana, id, number)).rejects.toEqual(problem('no-revision'))
  })

  test('restoring makes a new revision', async () => {
    const id = await write('tides', ['1', '2', '3', '4', '5'])
    await expect(history.restore(null, id, 2, { summary: '', base: 5 })).rejects.toEqual(problem('signed-out'))
    await expect(history.restore(bea, id, 2, { summary: '', base: 4 })).rejects.toEqual(problem('conflict'))
    expect(await history.restore(bea, id, 2, { summary: 'Better', base: 5 })).toEqual({ revision: 6, waiting: false })
    expect(textsOf(await history.read(ana, id, 6))).toEqual(['2'])
    expect((await history.list(ana, id)).revisions[0]).toMatchObject({ number: 6, kind: 'restore', restoredFrom: 2, summary: 'Better', author: { name: 'bea' } })
    expect(await history.restore(bea, id, 2, { summary: '', base: 6 })).toEqual({ revision: 6, waiting: false })
  })
})

describe('hiding a revision', () => {
  const hide = (actor: Actor | null, id: string, number: number, more = {}) => history.hide(actor, id, number, { content: true, summary: true, reason: 'Phone number', ...more })

  test('takes it from everyone except moderators', async () => {
    const id = await write('tides', ['secret', 'fine'], { title: 'T' })
    await expect(hide(bea, id, 1)).rejects.toEqual(problem('not-allowed'))
    await expect(hide(ana, id, 1, { reason: ' ' })).rejects.toEqual(problem('invalid', { field: 'reason' }))
    await hide(ana, id, 1)

    const seen = (await history.list(bea, id)).revisions[1]
    expect(seen).toMatchObject({ number: 1, summary: null, address: null, contentHidden: true, summaryHidden: true })
    expect(JSON.stringify([await history.list(bea, id), await everyChange(bea)])).not.toContain('Save secret')
    await expect(history.read(bea, id, 1)).rejects.toEqual(problem('hidden'))
    await expect(history.compare(bea, id, 1, 2)).rejects.toEqual(problem('hidden'))
    await expect(history.restore(bea, id, 1, { summary: '', base: 2 })).rejects.toEqual(problem('hidden'))

    expect((await history.list(ana, id)).revisions[1]).toMatchObject({ summary: 'Save secret', contentHidden: true })
    expect(textsOf(await history.read(ana, id, 1))).toEqual(['secret'])
    await hide(ana, id, 1, { content: false, summary: false, reason: 'It was fine' })
    expect(textsOf(await history.read(bea, id, 1))).toEqual(['secret'])
    const log = await world.db.select().from(schema.moderationLog).where(eq(schema.moderationLog.action, 'hide-revision'))
    expect(log.map(({ details }) => details)).toMatchObject([
      { page: 'tides', number: 1, content: [false, true], summary: [false, true], reason: 'Phone number' },
      { content: [true, false], summary: [true, false], reason: 'It was fine' },
    ])
  })

  test('covers every revision with the same content', async () => {
    const id = await write('tides', ['secret', 'fine'])
    await history.restore(ana, id, 1, { summary: '', base: 2 })
    await expect(hide(ana, id, 1)).rejects.toEqual(problem('current-revision'))
    await expect(hide(ana, id, 3)).rejects.toEqual(problem('current-revision'))
    await hide(ana, id, 3, { content: false })
    await world.core.pages.save(ana, id, { ...content('new'), base: 3 })
    await hide(ana, id, 1)
    expect((await history.list(bea, id)).revisions.map(({ contentHidden }) => contentHidden)).toEqual([false, true, false, true])
  })

  test('never shows hidden text in a conflict', async () => {
    const id = await write('tides', ['secret', 'theirs'])
    await hide(ana, id, 1)
    const error = await world.core.pages.save(bea, id, { ...content('mine'), base: 1 }).catch((error) => error)
    expect(error).toEqual(problem('conflict'))
    expect(JSON.stringify(error.details)).not.toContain('secret')
  })
})

describe('recent changes', () => {
  test('can be filtered by person and category', async () => {
    await write('tides', ['1'])
    await write('guide:moon', ['1', '2'], {}, bea)
    const names = async (filter: object) => (await everyChange(null, filter)).map(({ page, number }) => `${page.category}:${page.name} ${number}`)
    expect(await names({})).toEqual(['guide:moon 2', 'guide:moon 1', ':tides 1', expect.any(String), expect.any(String)])
    expect(await names({ person: 'Bea' })).toEqual(['guide:moon 2', 'guide:moon 1'])
    expect(await names({ category: 'guide' })).toEqual(['guide:moon 2', 'guide:moon 1'])
    expect(await names({ category: '', person: 'bea' })).toEqual([])
    expect(await names({ person: 'nobody' })).toEqual([])
  })

  test('tell which pages are deleted', async () => {
    const id = await write('tides', ['1'])
    await write('sea', ['1'])
    await world.core.pages.delete(ana, id, '')
    const { changes } = await history.changes(ana, wikiId, {})
    const deleted = changes.flatMap((change) => (change.on === 'page' && change.page.deleted ? [change.page.id] : []))
    expect(deleted).toEqual([id, id])
  })

  test('are listed once each while new ones come in', async () => {
    const id = await write('tides', Array.from({ length: 118 }, (_, index) => `v${index + 1}`))
    const seen: number[] = []
    let before: string | undefined
    for (let part = 0; part < 3; part++) {
      const { changes, next } = await history.changes(null, wikiId, { before })
      seen.push(...changes.flatMap((change) => change.on === 'page' && change.page.id === id ? [change.number] : []))
      await world.core.pages.save(ana, id, { ...content(`new ${part}`), base: 118 + part })
      expect(next === null).toBe(part === 2)
      before = next ?? undefined
    }
    expect(seen).toEqual(Array.from({ length: 118 }, (_, index) => 118 - index))
    await expect(history.changes(null, wikiId, { before: 'nonsense' })).resolves.toMatchObject({ changes: expect.any(Array) })
  })
})

describe('view limits', () => {
  test('cover changes, lists and their counts', async () => {
    const id = await write('staff:plans', ['Plan'], { title: 'Secret plan', tags: ['secret', 'sea'] })
    await write('tides', ['1'], { tags: ['sea'] })
    await override(world, wikiId, { category: 'staff' }, { view: 'admin' })
    const everything = async (actor: Actor | null) => JSON.stringify([
      await everyChange(actor), await everyChange(actor, { category: 'staff' }), await world.core.pages.list(actor, wikiId, {}), await world.core.pages.list(actor, wikiId, { category: 'staff' }),
      await world.core.pages.list(actor, wikiId, { tag: 'secret' }), await world.core.pages.categories(actor, wikiId), await world.core.pages.tags(actor, wikiId),
    ])
    for (const actor of [null, bea]) {
      expect(await everything(actor)).not.toMatch(/staff|ecret/)
      expect(await world.core.pages.tags(actor, wikiId)).toEqual([{ name: 'sea', pages: 1 }])
      for (const attempt of [() => history.list(actor, id), () => history.read(actor, id, 1), () => history.compare(actor, id, 1, 1)]) await expect(attempt()).rejects.toEqual(problem('no-page'))
    }
    expect(await world.core.pages.categories(ana, wikiId)).toEqual([{ name: '', pages: 3 }, { name: 'staff', pages: 1 }])
    expect(await world.core.pages.tags(ana, wikiId)).toEqual([{ name: 'sea', pages: 2 }, { name: 'secret', pages: 1 }])
    expect((await everyChange(ana)).some(({ page }) => page.title === 'Secret plan')).toBe(true)

    await world.db.update(schema.pages).set({ category: 'open' }).where(eq(schema.pages.id, id))
    expect((await everyChange(bea)).some(({ page }) => page.title === 'Secret plan')).toBe(true)
    expect(await world.core.pages.categories(bea, wikiId)).toEqual([{ name: '', pages: 3 }, { name: 'open', pages: 1 }])
  })

  test('hide deleted pages from people who may not delete', async () => {
    const id = await write('tides', ['gone'])
    await world.db.update(schema.pages).set({ deletedAt: new Date() }).where(eq(schema.pages.id, id))
    expect((await everyChange(bea)).some(({ page }) => page.id === id)).toBe(false)
    expect((await everyChange(ana)).some(({ page }) => page.id === id)).toBe(true)
    await expect(history.list(bea, id)).rejects.toEqual(problem('no-page'))
    expect((await history.list(ana, id)).revisions).toHaveLength(1)
  })
})
