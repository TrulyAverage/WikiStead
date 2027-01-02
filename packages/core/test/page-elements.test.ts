import type { ElementNode } from '@wikistead/document'
import { afterEach, beforeEach, expect, test } from 'vitest'
import type { Actor, Core } from '../src/index.ts'
import { imagesOf } from '../src/index.ts'
import { appoint, at, content, createWorld, problem, type World } from './setup.ts'

let world: World
let core: Core
let ana: Actor
let wikiId: string
beforeEach(async () => {
  world = await createWorld()
  core = world.core
  ana = await world.person('ana')
  wikiId = (await core.wikis.create(ana, { name: 'Skerry', address: 'skerry', preset: 'open' })).id
  await core.elements.add(ana, wikiId, { from: 'card', label: 'Card' })
})
afterEach(() => world.close())

const card = (settings: Record<string, string>, text?: string): ElementNode => ({ type: 'own:card', settings, ...(text && { children: content(text).document.children }) })
const page = (...children: ElementNode[]) => ({ ...content('x'), document: { version: 1 as const, children } })

test('a page with an element is stored, given back and found', async () => {
  const { id } = await core.pages.create(ana, wikiId, at('mara'), page(card({ name: 'Mara Lind', portrait: 'mara.png' }, 'Keeper.')))
  const markup = await core.pages.markup(ana, id)
  expect(markup).toBe(':::card{name="Mara Lind" portrait="mara.png"}\nKeeper.\n:::\n')
  const parsed = await core.pages.parse(ana, wikiId, markup)
  expect(parsed).toMatchObject({ ok: true, document: page(card({ name: 'Mara Lind', portrait: 'mara.png' }, 'Keeper.')).document })
  if (parsed.ok) expect(imagesOf(parsed.document)).toEqual(['mara.png'])
  expect((await core.search.find(ana, wikiId, { text: 'lind', ip: '10.1.1.1' })).total).toBe(1)
})

test('a wrong name keeps a page from being saved, unless it was there before', async () => {
  await expect(core.pages.create(ana, wikiId, at('x'), page({ type: 'own:gone' }))).rejects.toEqual(problem('invalid', { field: 'text' }))
  expect(await core.pages.parse(ana, wikiId, 'a\n\n:::gone\nx\n:::\n')).toMatchObject({ ok: false, problems: [{ line: 3 }] })
  const { id } = await core.pages.create(ana, wikiId, at('mara'), page(card({ name: 'Mara' })))
  await core.elements.remove(ana, wikiId, 'card')
  expect(await core.pages.parse(ana, wikiId, ':::card{name="Mar"}\n:::\n')).toMatchObject({ ok: false })
  expect(await core.pages.parse(ana, wikiId, ':::card{name="Mar"}\n:::\n', { pageId: id })).toMatchObject({ ok: true })
  expect(await core.pages.save(ana, id, { ...page(card({ name: 'Mar' })), base: 1 })).toMatchObject({ revision: 2 })
  await expect(core.pages.create(ana, wikiId, at('y'), page(card({})))).rejects.toEqual(problem('invalid'))
})

test('a former name still works, and elements of another wiki do not', async () => {
  await core.elements.rename(ana, wikiId, 'card', 'person')
  await core.pages.create(ana, wikiId, at('a'), page(card({}), { type: 'own:person' }))
  const other = (await core.wikis.create(ana, { name: 'Other', address: 'other', preset: 'open' })).id
  await expect(core.pages.create(ana, other, at('a'), page(card({})))).rejects.toEqual(problem('invalid'))
})

test('comparisons name elements and fields the way people know them', async () => {
  const { id } = await core.pages.create(ana, wikiId, at('mara'), page(card({ name: 'Mara' })))
  await core.pages.save(ana, id, { ...page(card({ name: 'Mara', side: 'Villain', other: 'x' })), base: 1 })
  const rows = [{ kind: 'changed', label: 'Card', settings: [{ label: 'Side', before: 'Hero', after: 'Villain' }, { label: 'other', before: '', after: 'x' }] }]
  expect((await core.history.compare(ana, id, 1, 2)).rows).toMatchObject(rows)
  await core.elements.remove(ana, wikiId, 'card')
  expect((await core.history.compare(ana, id, 1, 2)).rows).toMatchObject(rows)
})

test('someone who waits for approval can go on with an element that was deleted meanwhile', async () => {
  const ben = await appoint(world, wikiId, await world.person('ben'), 'member')
  await world.db.execute('update wikis set approvals = 9')
  const { id, waiting } = await core.pages.create(ben, wikiId, at('new'), page(card({ name: 'One' })))
  expect(waiting).toBe(true)
  await core.elements.remove(ana, wikiId, 'card')
  const own = { id, version: (await core.waiting.read(ben, id)).version }
  expect(await core.pages.parse(ben, wikiId, ':::card{name="Two"}\n:::\n', { own })).toMatchObject({ ok: true })
  await core.pages.create(ben, wikiId, at('new'), { ...page(card({ name: 'Two' })), own })
  const change = await core.waiting.read(ana, id)
  expect((await core.waiting.approve(ana, id, { version: change.version })).page).not.toBeNull()
})
