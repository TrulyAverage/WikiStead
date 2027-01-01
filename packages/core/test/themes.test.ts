import { schema } from '@wikistead/db'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, expect, test } from 'vitest'
import type { Actor, Core } from '../src/index.ts'
import { appoint, at, cast, content, createWorld, override, problem, tally, type World } from './setup.ts'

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

const add = (name: string, from = 'night', actor: Actor | null = ana) => {
  world.pass({ seconds: 1 })
  return core.themes.add(actor, wikiId, { from, name })
}
const names = async () => (await core.themes.list(ana, wikiId)).themes.map(({ name }) => name)
const log = async () => (await core.log.list(ana, wikiId, { group: 'settings' })).entries.map(({ action, details }) => [action, details])
const themeOf = async (path: string) => {
  const found = await core.pages.find(null, wikiId, at(path))
  return found.kind === 'page' ? found.page.look.name : found.kind
}

test('a new wiki has the standard theme, which needs no CSS', async () => {
  expect(await core.themes.list(ana, wikiId)).toEqual({
    themes: [{ id: expect.any(String), name: 'Standard', adminsOnly: false, versionId: expect.any(String), values: {}, css: false, usedBy: { wiki: true, categories: [], pages: 0 }, drafts: [] }],
    categories: [], cssOff: null,
  })
  expect((await core.wikis.open(null, wikiId)).look).toEqual({ id: expect.any(String), name: 'Standard', css: null, own: false, paper: '#ffffff', logo: null })
})

test('a page uses its own theme, then that of its category, then that of the wiki', async () => {
  const [night, harbour, field] = [await add('Night'), await add('Harbour', 'harbour'), await add('Field', 'field')]
  await core.pages.create(ana, wikiId, at('tides'), content('x'))
  await core.pages.create(ana, wikiId, at('tale:one'), content('x'))
  const { id } = await core.pages.create(ana, wikiId, at('tale:two'), content('x'))
  await world.db.update(schema.pageContents).set({ themeId: field }).where(eq(schema.pageContents.pageId, id))
  await core.themes.choose(ana, wikiId, { category: null, theme: harbour })
  await core.themes.choose(ana, wikiId, { category: 'tale', theme: night })
  expect([await themeOf('tides'), await themeOf('tale:one'), await themeOf('tale:two')]).toEqual(['Harbour', 'Night', 'Field'])
  expect((await core.wikis.open(null, wikiId)).look).toMatchObject({ id: harbour, css: expect.any(String) })
  const { themes, categories } = await core.themes.list(ana, wikiId)
  expect(Object.fromEntries(themes.map(({ name, usedBy }) => [name, usedBy]))).toEqual({
    Standard: { wiki: false, categories: [], pages: 0 }, Harbour: { wiki: true, categories: [], pages: 0 }, Night: { wiki: false, categories: ['tale'], pages: 0 }, Field: { wiki: false, categories: [], pages: 1 },
  })
  expect(categories).toEqual([{ name: 'tale', theme: night }])

  await core.themes.remove(ana, wikiId, field)
  expect(await themeOf('tale:two')).toBe('Night')
  await core.themes.remove(ana, wikiId, night)
  expect(await themeOf('tale:two')).toBe('Harbour')
  await expect(core.themes.remove(ana, wikiId, harbour)).rejects.toEqual(problem('theme-in-use'))
  expect(await names()).toEqual(['Standard', 'Harbour'])
})

test('the rules of a category and its theme do not get in the way of each other', async () => {
  const night = await add('Night')
  await core.themes.choose(ana, wikiId, { category: 'tale', theme: night })
  await core.pages.setCategoryAccess(ana, wikiId, 'tale', {}, { edit: 'admin' })
  await core.pages.setCategoryAccess(ana, wikiId, 'tale', { edit: 'admin' }, {})
  expect((await core.themes.list(ana, wikiId)).categories).toContainEqual({ name: 'tale', theme: night })
  await core.pages.setCategoryAccess(ana, wikiId, 'tale', {}, { edit: 'admin' })
  await core.themes.choose(ana, wikiId, { category: 'tale', theme: null })
  expect((await core.pages.categoryAccess(ana, wikiId, 'tale')).category).toEqual({ edit: 'admin' })
  await core.pages.setCategoryAccess(ana, wikiId, 'tale', { edit: 'admin' }, {})
  expect(await world.db.select().from(schema.categories)).toEqual([])
  for (const category of ['Tale', 'a b', '']) await expect(core.themes.choose(ana, wikiId, { category, theme: night })).rejects.toEqual(problem('invalid', { field: 'category' }))
})

test('only people who manage the wiki can work on its themes', async () => {
  const people = await cast(world, wikiId)
  const night = await add('Night')
  const attempts = (actor: Actor | null) => [
    () => core.themes.list(actor, wikiId), () => add('Mine', 'field', actor), () => core.themes.change(actor, wikiId, night, { name: 'Mine' }),
    () => core.themes.choose(actor, wikiId, { category: null, theme: night }), () => core.themes.remove(actor, wikiId, night),
  ]
  for (const role of ['visitor', 'user', 'member', 'trusted', 'moderator'] as const) {
    for (const attempt of attempts(people[role])) await expect(attempt()).rejects.toEqual(problem(role === 'visitor' ? 'signed-out' : 'not-allowed'))
  }
  await core.themes.list(people.admin!, wikiId)
  await add('Theirs', 'field', people.admin)
})

test('themes of another wiki are not found', async () => {
  const other = (await core.wikis.create(ana, { name: 'Other', address: 'other', preset: 'open' })).id
  const theirs = await core.themes.add(ana, other, { from: 'night', name: 'Night' })
  const { versionId } = (await core.themes.list(ana, other)).themes.find(({ name }) => name === 'Standard')!
  for (const attempt of [
    () => core.themes.change(ana, wikiId, theirs, { name: 'x' }), () => core.themes.remove(ana, wikiId, theirs),
    () => core.themes.choose(ana, wikiId, { category: null, theme: theirs }), () => core.themes.choose(ana, wikiId, { category: 'tale', theme: theirs }),
    () => core.themes.remove(ana, wikiId, 'not an id'),
  ]) await expect(attempt()).rejects.toEqual(problem('no-theme'))
  expect(await core.themes.css(wikiId, versionId)).toBeNull()
  expect(await core.themes.css(other, versionId)).toEqual({ css: '', off: false })
  expect(await core.themes.css(wikiId, 'not an id')).toBeNull()
})

test('a theme has its CSS with the fonts it uses', async () => {
  await core.themes.choose(ana, wikiId, { category: null, theme: await add('Night') })
  const { look } = await core.wikis.open(null, wikiId)
  expect(look.paper).toBe('#1d1a33')
  const { css } = (await core.themes.css(wikiId, look.css!))!
  expect(css).toContain('--ws-paper: #1d1a33')
  expect(css).toContain("font-family: 'WS Newsreader'")
  expect(css).not.toContain('Archivo')
})

test('names are needed and differ', async () => {
  await add(' Night ')
  expect(await names()).toEqual(['Standard', 'Night'])
  await expect(add('NIGHT')).rejects.toEqual(problem('invalid', { field: 'name' }))
  await expect(add('')).rejects.toEqual(problem('invalid', { field: 'name' }))
  await expect(add('x'.repeat(61))).rejects.toEqual(problem('invalid', { field: 'name' }))
  await expect(add('New', 'constructor')).rejects.toEqual(problem('invalid', { field: 'from' }))
  const night = (await core.themes.list(ana, wikiId)).themes[1]!.id
  await expect(core.themes.change(ana, wikiId, night, { name: 'standard' })).rejects.toEqual(problem('invalid', { field: 'name' }))
  await core.themes.change(ana, wikiId, night, { name: 'NIGHT', adminsOnly: true })
  expect((await core.themes.list(ana, wikiId)).themes[1]).toMatchObject({ name: 'NIGHT', adminsOnly: true })
})

test('a wiki has at most 50 themes, however fast they are added', async () => {
  for (let index = 2; index < 49; index++) await add(`Theme ${index}`, 'standard')
  expect(await tally(5, (index) => add(`Last ${index}`, 'standard'))).toEqual({ ok: 2, 'theme-limit': 3 })
  expect(await names()).toHaveLength(50)
})

test('everything is in the log', async () => {
  const night = await add('Night')
  for (const step of [
    () => core.themes.change(ana, wikiId, night, { name: 'Dark', adminsOnly: true }), () => core.themes.change(ana, wikiId, night, { name: 'Dark', adminsOnly: true }),
    () => core.themes.choose(ana, wikiId, { category: 'tale', theme: night }), () => core.themes.choose(ana, wikiId, { category: 'tale', theme: night }),
    () => core.themes.choose(ana, wikiId, { category: null, theme: night }), () => core.themes.choose(ana, wikiId, { category: 'tale', theme: null }),
    async () => core.themes.remove(ana, wikiId, (await core.themes.list(ana, wikiId)).themes.find(({ name }) => name === 'Standard')!.id),
  ]) {
    world.pass({ seconds: 1 })
    await step()
  }
  expect((await log()).reverse()).toEqual([
    ['theme-added', { theme: 'Night' }], ['theme-changed', { theme: 'Night', name: 'Dark', adminsOnly: true }], ['theme-chosen', { category: 'tale', theme: 'Dark' }],
    ['theme-chosen', { theme: 'Dark' }], ['theme-chosen', { category: 'tale', theme: null }], ['theme-removed', { theme: 'Standard' }],
  ])
})

test('someone who can read one page of a closed wiki learns only the look of that page', async () => {
  await core.themes.choose(ana, wikiId, { category: null, theme: await add('Secret plans') })
  const { id } = await core.pages.create(ana, wikiId, at('open'), content('x'))
  const { permissions, ...settings } = await core.wikis.settings(ana, wikiId)
  await core.wikis.updateSettings(ana, wikiId, { ...settings, permissions: { ...permissions, view: 'member' } })
  await override(world, wikiId, { page: id }, { view: 'visitor' })
  const found = await core.pages.find(null, wikiId, at('open'))
  expect(found.kind === 'page' && found.page.look).toEqual({ id: null, name: null, css: expect.any(String), paper: '#1d1a33', own: false, logo: null })
  const reader = await appoint(world, wikiId, await world.person('bea'), 'member')
  expect(await themeOf('open')).toBe(null)
  const theirs = await core.pages.find(reader, wikiId, at('open'))
  expect(theirs.kind === 'page' && theirs.page.look.name).toBe('Secret plans')
})
