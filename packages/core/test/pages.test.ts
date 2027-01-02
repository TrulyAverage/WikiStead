import { schema } from '@wikistead/db'
import { coreRegistry, validateDocument } from '@wikistead/document'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { type Actor, can, formatPageName, type Overrides, PRESETS, type Role, ROLES } from '../src/index.ts'
import { appoint, at, cast, content, createWorld, override, problem, tally, textsOf, type World } from './setup.ts'

let world: World
let ana: Actor
let wikiId: string
beforeEach(async () => {
  world = await createWorld()
  ana = await world.person('ana')
  wikiId = (await world.core.wikis.create(ana, { name: 'Skerry', address: 'skerry', preset: 'members' })).id
})
afterEach(() => world.close())

const create = (path: string, texts: string | string[] = 'Water', actor: Actor | null = ana, more = {}) =>
  world.core.pages.create(actor, wikiId, at(path), content(texts, more))
const read = async (path: string, actor: Actor | null = ana) => {
  const found = await world.core.pages.find(actor, wikiId, at(path))
  if (found.kind !== 'page') throw new Error(`${path} is ${found.kind}`)
  return found.page
}

describe('pages', () => {
  test('can be created and read', async () => {
    const page = await create('guide:Tide tables', 'High water', ana, { title: ' Tide tables ', tags: ['Sea', 'sea', 'moon'], summary: 'First version' })
    expect(page).toMatchObject({ category: 'guide', name: 'tide-tables' })
    expect(await read('Guide:tide_tables', null)).toMatchObject({
      id: page.id, title: 'Tide tables', tags: ['moon', 'sea'], revision: 1, changedBy: { name: 'ana' },
      document: content('High water').document, can: { edit: false, rename: false, delete: false, moderate: false, manage: false },
    })
    expect((await read('guide:tide-tables')).can).toEqual({ edit: true, rename: true, delete: true, upload: true, moderate: true, manage: true })
  })

  test('that do not exist say who may create them', async () => {
    const bo = await world.person('bea')
    expect(await world.core.pages.find(ana, wikiId, at('tides'))).toEqual({ kind: 'missing', mayCreate: true })
    expect(await world.core.pages.find(bo, wikiId, at('tides'))).toEqual({ kind: 'missing', mayCreate: false })
    expect(await world.core.pages.find(null, wikiId, at('tides'))).toEqual({ kind: 'missing', mayCreate: false })
    await expect(create('tides', 'x', bo)).rejects.toEqual(problem('not-allowed'))
    await expect(create('tides', 'x', null)).rejects.toEqual(problem('signed-out'))
  })

  test('need a valid title, tags, summary and text', async () => {
    for (const title of ['', '  ', 'x'.repeat(201), 'a\nb']) await expect(create('a', 'x', ana, { title })).rejects.toEqual(problem('invalid', { field: 'title' }))
    await expect(create('a', 'x', ana, { tags: ['a:b'] })).rejects.toEqual(problem('invalid', { field: 'tags' }))
    await expect(create('a', 'x', ana, { summary: 'x'.repeat(301) })).rejects.toEqual(problem('invalid', { field: 'summary' }))
    const bad = { ...content('x'), document: { version: 1 as const, children: [{ type: 'script' }] } }
    await expect(world.core.pages.create(ana, wikiId, at('a'), bad)).rejects.toEqual(problem('invalid', { field: 'text' }))
    // Escaping doubles the length of this text as markup.
    await expect(create('b', Array.from({ length: 499 }, () => '\\*'.repeat(501)))).rejects.toEqual(problem('invalid', { field: 'text', message: 'This page is too large.' }))
  })

  test('two people creating one address at once get one page', async () => {
    const bo = await appoint(world, wikiId, await world.person('bea'), 'member')
    expect(await tally(8, (index) => create('tides', `Water ${index}`, index % 2 ? ana : bo))).toEqual({ ok: 1, 'page-exists': 7 })
  })

  test('pressing Create twice makes one page', async () => {
    const [one, two] = await Promise.all([create('tides'), create('tides')])
    expect(one).toEqual(two)
    world.pass({ minutes: 2 })
    await expect(create('tides')).rejects.toEqual(problem('page-exists'))
  })

  test('a new wiki has a home page and a guide', async () => {
    const [home, guide] = [await read('home', null), await read('guide', null)]
    expect(home.changedBy.name).toBe('ana')
    for (const page of [home, guide]) expect(validateDocument(page.document, coreRegistry).ok).toBe(true)
    expect(JSON.stringify(guide.document)).toContain('infobox')
    expect(home.can).toMatchObject({ rename: false, delete: false })
    expect((await read('home')).can).toMatchObject({ edit: true, rename: false, delete: false })
  })

  test('tells which links lead somewhere', async () => {
    await create('guide:tides')
    expect(await world.core.pages.existing(null, wikiId, [at('home'), at('guide:tides'), at('tides'), at('moon')])).toEqual(new Set(['home', 'guide:tides']))
    expect(await world.core.pages.existing(null, wikiId, [])).toEqual(new Set())
  })

  test('gives and reads markup', async () => {
    const { id } = await create('tides', ['One', 'Two'])
    expect(await world.core.pages.markup(ana, id)).toBe('One\n\nTwo\n')
    expect(await world.core.pages.parse(ana, wikiId, 'One\n\nTwo')).toMatchObject({ ok: true, document: content(['One', 'Two']).document })
    await expect(world.core.pages.parse(null, wikiId, 'One')).rejects.toEqual(problem('signed-out'))
  })
})

describe('saving', () => {
  const texts = ['1', '2', '3', '4']
  const save = (pageId: string, base: number, texts: string | string[], actor: Actor = ana, more = {}) => world.core.pages.save(actor, pageId, { ...content(texts, more), base })

  test('makes a new revision', async () => {
    const { id } = await create('tides', texts)
    expect(await save(id, 1, ['1', 'two'])).toMatchObject({ page: { id }, revision: 2, merged: false, changed: true })
    expect(textsOf(await read('tides'))).toEqual(['1', 'two'])
  })

  test('without a change makes none', async () => {
    const { id } = await create('tides', texts)
    expect(await save(id, 1, texts)).toMatchObject({ page: { id }, revision: 1, merged: false, changed: false })
    const results = await Promise.all([save(id, 1, 'new'), save(id, 1, 'new')])
    expect(results.map(({ changed }) => changed).sort()).toEqual([false, true])
    expect(await read('tides')).toMatchObject({ revision: 2 })
  })

  test('at the same moment keeps changes to different elements', async () => {
    const { id } = await create('tides', texts)
    const changed = (index: number) => texts.map((text, other) => (index === other ? `${text}!` : text))
    expect(await tally(4, (index) => save(id, 1, changed(index)))).toEqual({ ok: 4 })
    const page = await read('tides')
    expect(textsOf(page)).toEqual(['1!', '2!', '3!', '4!'])
    expect(page.revision).toBe(5)
  })

  test('changes to the same element are never overwritten', async () => {
    const bo = await appoint(world, wikiId, await world.person('bea'), 'member')
    const { id } = await create('tides', texts)
    await save(id, 1, ['1', 'zwei', '3', '4'], bo, { title: 'Moon' })
    await expect(save(id, 1, ['1', 'two', '3', '4!'], ana, { title: 'Sun' })).rejects.toEqual(problem('conflict', {
      details: { theme: null,
        revision: 2, tags: [], title: { mine: 'Sun', theirs: 'Moon' }, parts: expect.arrayContaining([
          { kind: 'conflict', mine: content('two').document.children, theirs: content('zwei').document.children },
        ]), by: { name: 'bea', username: 'bea', deleted: false, imported: false },
      },
    }))
    expect(textsOf(await read('tides'))).toEqual(['1', 'zwei', '3', '4'])
  })

  test('needs a base that exists', async () => {
    const { id } = await create('tides')
    for (const base of [0, 2, 1.5, NaN]) await expect(save(id, base, 'x')).rejects.toEqual(problem('invalid'))
  })

  test('is limited, more so for new accounts, but not for moderators', async () => {
    const bo = await appoint(world, wikiId, await world.person('bea'), 'member')
    const { id } = await create('tides')
    const write = (actor: Actor) => async (index: number) => save(id, (await read('tides')).revision, `${actor.username} ${index}`, actor).catch((error) => { if (error.code !== 'conflict') throw error })
    for (let index = 0; index < 15; index++) await write(bo)(index)
    await expect(write(bo)(15)).rejects.toEqual(problem('too-many-attempts'))
    for (let index = 0; index < 20; index++) await write(ana)(index)
    world.pass({ days: 4 })
    for (let index = 0; index < 60; index++) await write(bo)(index)
    await expect(write(bo)(60)).rejects.toEqual(problem('too-many-attempts'))
  })

  test('is refused as soon as the role is lowered', async () => {
    const bo = await appoint(world, wikiId, await world.person('bea'), 'member')
    const { id } = await create('tides', 'x', bo)
    await world.core.members.remove(ana, wikiId, bo.accountId)
    await expect(save(id, 1, 'y', bo)).rejects.toEqual(problem('not-allowed'))
  })
})

describe('permission', () => {
  test('follows page, category and wiki for everyone', async () => {
    const people = await cast(world, wikiId)
    const choices: Overrides[] = [{}, { view: 'member' }, { view: 'admin', edit: 'admin' }, { view: 'visitor', edit: 'user' }, { edit: 'moderator', view: 'user' }]
    const pages: { id: string; category: Overrides; page: Overrides; path: string }[] = []
    for (const [index, category] of choices.entries()) {
      for (const [other, page] of choices.entries()) {
        const path = `c${index}:p${other}`
        pages.push({ ...await create(path), path, category, page })
        await override(world, wikiId, { page: pages.at(-1)!.id }, page)
      }
      await override(world, wikiId, { category: `c${index}` }, category)
    }
    for (const permissions of [PRESETS.members.permissions, PRESETS.open.permissions, PRESETS.private.permissions]) {
      await world.db.update(schema.wikis).set({ permissions }).where(eq(schema.wikis.id, wikiId))
      for (const role of ROLES) {
        const seen = await world.core.pages.existing(people[role], wikiId, pages.map(({ path }) => at(path)))
        const inside = can(role, 'view', permissions)
        const listed = inside ? new Set((await world.core.pages.list(people[role], wikiId, {})).pages.map(formatPageName)) : null
        for (const { path, category, page } of pages) {
          const expected = can(role, 'view', permissions, category, page)
          const found = await world.core.pages.find(people[role], wikiId, at(path)).catch((error) => ({ kind: error.code as 'private' }))
          expect([role, path, found.kind]).toEqual([role, path, expected ? 'page' : inside ? 'missing' : 'private'])
          if (found.kind === 'page') expect(found.page.can.edit).toBe(can(role, 'edit', permissions, category, page))
          expect(seen.has(path)).toBe(expected)
          if (listed) expect(listed.has(path)).toBe(expected)
        }
      }
    }
  })

  test('to save follows the same rules', async () => {
    const people = await cast(world, wikiId)
    const { id } = await create('staff:notes', 'x')
    const attempt = async (role: Role) => world.core.pages.save(people[role], id, { ...content(role), base: 1 }).then(() => 'ok', (error) => error.code)
    const all = async () => Object.fromEntries(await Promise.all(ROLES.map(async (role) => [role, await attempt(role)])))
    await override(world, wikiId, { page: id }, { edit: 'admin' })
    expect(await all()).toMatchObject({ visitor: 'signed-out', user: 'not-allowed', member: 'not-allowed', trusted: 'not-allowed', moderator: 'not-allowed' })
    await override(world, wikiId, { category: 'staff' }, { view: 'moderator' })
    expect(await all()).toMatchObject({ visitor: 'no-page', user: 'no-page', member: 'no-page', trusted: 'no-page', moderator: 'not-allowed' })
  })

  test('to create follows the category', async () => {
    const people = await cast(world, wikiId)
    await override(world, wikiId, { category: 'staff' }, { create: 'admin' })
    await override(world, wikiId, { category: 'play' }, { create: 'user' })
    const all = async (category: string) => Object.fromEntries(await Promise.all(ROLES.map(async (role) =>
      [role, await create(`${category}:${role}`, 'x', people[role]).then(() => 'ok', (error) => error.code)])))
    expect(await all('staff')).toEqual({ visitor: 'signed-out', user: 'not-allowed', member: 'not-allowed', trusted: 'not-allowed', moderator: 'not-allowed', admin: 'ok', owner: 'ok' })
    expect(await all('play')).toEqual({ visitor: 'signed-out', user: 'ok', member: 'ok', trusted: 'ok', moderator: 'ok', admin: 'ok', owner: 'ok' })
  })

  test('a taken address of a hidden page is refused without saying more', async () => {
    const bo = await appoint(world, wikiId, await world.person('bea'), 'member')
    const { id } = await create('plans', 'Secret', ana, { title: 'Secret title' })
    await override(world, wikiId, { page: id }, { view: 'admin' })
    const error = await create('plans', 'x', bo).catch((error) => error)
    expect(error).toEqual(problem('page-exists', { details: { visible: false } }))
    expect(JSON.stringify(error) + error.message).not.toContain('Secret')
  })

  test('a wiki waiting for approval shows pages to its members only', async () => {
    await world.db.update(schema.wikis).set({ status: 'pending' }).where(eq(schema.wikis.id, wikiId))
    await expect(world.core.pages.find(null, wikiId, at('home'))).rejects.toEqual(problem('wiki-pending'))
    expect((await read('home')).title).toBeTruthy()
  })
})
