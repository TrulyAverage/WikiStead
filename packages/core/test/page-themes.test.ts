import { schema } from '@wikistead/db'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, expect, test } from 'vitest'
import type { Actor, Core } from '../src/index.ts'
import { appoint, at, content, createWorld, problem, type World } from './setup.ts'

let world: World
let core: Core
let ana: Actor
let bea: Actor
let wikiId: string
let night: string
let harbour: string
let page: string
beforeEach(async () => {
  world = await createWorld()
  core = world.core
  ana = await world.person('ana')
  wikiId = (await core.wikis.create(ana, { name: 'Skerry', address: 'skerry', preset: 'open' })).id
  bea = await appoint(world, wikiId, await world.person('bea'), 'member')
  night = await core.themes.add(ana, wikiId, { from: 'night', name: 'Night' })
  harbour = await core.themes.add(ana, wikiId, { from: 'harbour', name: 'Harbour' })
  page = (await core.pages.create(ana, wikiId, at('tides'), content(['one', 'two']))).id
})
afterEach(() => world.close())

const read = async (actor: Actor | null = null) => {
  const found = await core.pages.find(actor, wikiId, at('tides'))
  if (found.kind !== 'page') throw new Error(found.kind)
  return found.page
}
const save = (actor: Actor, base: number, theme: string | null, texts = ['one', 'two']) => core.pages.save(actor, page, { ...content(texts, { theme }), base })
const choices = async (actor: Actor, theme: string | null = null) => (await core.themes.choices(actor, wikiId, { category: '', theme })).themes.map(({ name }) => name)

test('choosing only a theme makes a version, which can be compared and restored', async () => {
  expect(await save(bea, 1, night)).toMatchObject({ revision: 2, changed: true })
  expect(await save(bea, 2, night)).toMatchObject({ revision: 2, changed: false })
  expect(await read()).toMatchObject({ theme: night, look: { id: night, name: 'Night' } })
  expect((await core.history.compare(null, page, 1, 2)).theme).toEqual({ before: { id: null, name: null }, after: { id: night, name: 'Night' } })
  expect((await core.history.compare(null, page, 2, 2)).theme).toBeNull()
  expect(await core.history.read(null, page, 1)).toMatchObject({ theme: null })
  await core.history.restore(ana, page, 1, { summary: '', base: 2 })
  expect(await read()).toMatchObject({ theme: null, look: { name: 'Standard' } })
})

test('reverting someone takes their theme away', async () => {
  world.pass({ seconds: 1 })
  await save(bea, 1, night)
  await core.reverts.revert(ana, wikiId, bea.accountId, { since: null, until: null })
  expect(await read()).toMatchObject({ theme: null })
})

test('a theme and a text by two people are joined, two themes are a conflict', async () => {
  await save(ana, 1, night)
  expect(await save(bea, 1, null, ['one', 'three'])).toMatchObject({ merged: true })
  expect(await read()).toMatchObject({ theme: night })
  const error = await save(bea, 1, harbour, ['one', 'three']).catch((error) => error)
  expect(error).toEqual(problem('conflict'))
  expect(error.details.theme).toEqual({ mine: { id: harbour, name: 'Harbour' }, theirs: { id: night, name: 'Night' } })
})

test('only people who manage the wiki can choose a theme that is kept for them', async () => {
  await core.themes.change(ana, wikiId, night, { adminsOnly: true })
  expect(await choices(bea)).toEqual(['Standard', 'Harbour'].sort((a, b) => a.localeCompare(b)))
  expect(await choices(ana)).toContain('Night')
  await expect(save(bea, 1, night)).rejects.toEqual(problem('invalid', { field: 'theme' }))
  await expect(core.pages.create(bea, wikiId, at('mine'), content('x', { theme: night }))).rejects.toEqual(problem('invalid', { field: 'theme' }))
  await save(ana, 1, night)
  expect(await choices(bea, night)).toContain('Night')
  await save(bea, 2, night, ['one', 'by bea'])
  expect(await read()).toMatchObject({ theme: night, revision: 3 })
  // An old version is no way around it.
  await save(ana, 3, null, ['one', 'by bea'])
  await expect(save(bea, 4, night, ['one', 'by bea'])).rejects.toEqual(problem('invalid', { field: 'theme' }))
  await save(bea, 3, night, ['one', 'more by bea'])
  expect(await read()).toMatchObject({ theme: null })
})

test('a theme that is removed meanwhile does not keep anyone from saving', async () => {
  await save(ana, 1, night)
  await core.themes.remove(ana, wikiId, night)
  await core.themes.remove(ana, wikiId, harbour)
  expect(await read()).toMatchObject({ theme: null, look: { name: 'Standard' } })
  expect(await save(bea, 2, null)).toMatchObject({ changed: false })
  expect(await save(bea, 2, harbour)).toMatchObject({ changed: false })
  await save(bea, 2, harbour, ['one', 'three'])
  expect(await read()).toMatchObject({ theme: null, revision: 3 })
  expect((await core.history.compare(null, page, 1, 2)).theme).toEqual({ before: { id: null, name: null }, after: { id: night, name: null } })
  await expect(save(bea, 3, 'x')).rejects.toEqual(problem('invalid', { field: 'theme' }))
})

test('a theme of another wiki counts as removed', async () => {
  const other = (await core.wikis.create(ana, { name: 'Other', address: 'other', preset: 'open' })).id
  const theirs = await core.themes.add(ana, other, { from: 'clear', name: 'Secret' })
  expect(await save(bea, 1, theirs)).toMatchObject({ changed: false })
  await world.db.update(schema.pageContents).set({ themeId: theirs }).where(eq(schema.pageContents.pageId, page))
  expect(await read()).toMatchObject({ look: { name: 'Standard' } })
})

test('a theme waits for approval like a text', async () => {
  await world.db.update(schema.wikis).set({ approvals: 3 }).where(eq(schema.wikis.id, wikiId))
  await save(bea, 1, night)
  expect(await read()).toMatchObject({ theme: null })
  expect(await read(bea)).toMatchObject({ theme: night, look: { name: 'Night' }, shown: 'waiting' })
  const [change] = (await core.waiting.list(ana, wikiId, {})).changes
  const detail = await core.waiting.read(ana, change!.id)
  expect(detail.comparison?.theme).toEqual({ before: { id: null, name: null }, after: { id: night, name: 'Night' } })
  expect(detail).toMatchObject({ content: { theme: night } })
  // An admin chooses another one before it is approved.
  await save(ana, 1, harbour)
  const { conflict, comparison } = await core.waiting.read(ana, change!.id)
  expect(conflict?.theme).toEqual({ mine: { id: night, name: 'Night' }, theirs: { id: harbour, name: 'Harbour' } })
  expect(comparison).toBeNull()
  await expect(core.waiting.approve(ana, change!.id, { version: change!.version, picks: { parts: [], revision: 2 } })).rejects.toEqual(problem('invalid'))
  await core.waiting.approve(ana, change!.id, { version: change!.version, picks: { parts: [], revision: 2, theme: 'mine' } })
  expect(await read()).toMatchObject({ theme: night })
})

test('a waiting page from before there were themes can be read and approved', async () => {
  await world.db.update(schema.wikis).set({ approvals: 3 }).where(eq(schema.wikis.id, wikiId))
  const { id } = await core.pages.create(bea, wikiId, at('new'), content('x'))
  const [row] = await world.db.select().from(schema.waitingChanges)
  const { theme: _, ...old } = row!.content!
  await world.db.update(schema.waitingChanges).set({ content: old })
  const { version, content: shown } = await core.waiting.read(ana, id)
  expect(shown).toMatchObject({ theme: null })
  await core.waiting.approve(ana, id, { version })
})

test('the choices say what a page looks like without its own theme', async () => {
  await core.themes.choose(ana, wikiId, { category: 'tale', theme: night })
  expect((await core.themes.choices(bea, wikiId, { category: 'tale', theme: null })).usual).toMatchObject({ from: 'category', look: { name: 'Night' } })
  expect((await core.themes.choices(bea, wikiId, { category: 'guide', theme: null })).usual).toMatchObject({ from: 'wiki', look: { name: 'Standard' } })
})
