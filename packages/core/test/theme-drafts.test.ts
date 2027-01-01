import { schema } from '@wikistead/db'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, expect, test } from 'vitest'
import type { Actor, Core } from '../src/index.ts'
import { appoint, at, content, createWorld, override, PASSWORD, picture, problem, tally, type World } from './setup.ts'

let world: World
let core: Core
let ana: Actor
let ben: Actor
let wikiId: string
let theme: string
beforeEach(async () => {
  world = await createWorld()
  core = world.core
  ana = await world.person('ana')
  wikiId = (await core.wikis.create(ana, { name: 'Skerry', address: 'skerry', preset: 'open' })).id
  ben = await appoint(world, wikiId, await world.person('ben'), 'admin')
  theme = (await core.themes.list(ana, wikiId)).themes[0]!.id
})
afterEach(() => world.close())

const edit = (actor: Actor = ana) => core.themes.edit(actor, wikiId, theme)
const base = async () => (await edit()).theme.versionId
const save = async (values: Record<string, string | number | boolean>, saved = 0, actor: Actor = ana) =>
  (await core.themes.saveDraft(actor, wikiId, theme, { values, base: await base(), saved })).saved
const publish = async (values: Record<string, string | number | boolean>, more: { note?: string; base?: string } = {}, actor: Actor = ana) => {
  world.pass({ seconds: 1 })
  return core.themes.publish(actor, wikiId, theme, { values, base: more.base ?? await base(), note: more.note ?? '' })
}

test('a draft is there for its author until it is published or thrown away', async () => {
  expect(await edit()).toEqual({ theme: { id: theme, name: 'Standard', versionId: expect.any(String), number: 1, values: {} }, draft: null, newer: null, others: [], images: {} })
  const saved = await save({ bodySize: 19, ink: '#001122', corners: 0 })
  expect((await edit()).draft).toEqual({ values: { bodySize: 19, ink: '#001122' }, base: await base(), saved })
  expect(await save({ bodySize: 20 }, saved)).toBeGreaterThan(saved)
  expect((await core.wikis.open(null, wikiId)).look.css).toBeNull()

  await core.themes.discardDraft(ana, wikiId, theme)
  expect((await edit()).draft).toBeNull()
  await save({ bodySize: 20 })
  expect(await publish({ bodySize: 21 }, { note: '  Larger text ' })).toEqual({ number: 2 })
  expect(await edit()).toMatchObject({ theme: { number: 2, values: { bodySize: 21 } }, draft: null })
  expect((await core.wikis.open(null, wikiId)).look.css).toBe(await base())
  expect((await core.log.list(ana, wikiId, {})).entries[0]).toMatchObject({ action: 'theme-published', details: { theme: 'Standard', number: 2, note: 'Larger text' } })
})

test('others learn that there is a draft and not what is in it', async () => {
  await save({ bodySize: 19 })
  expect(await edit(ben)).toMatchObject({ draft: null, others: [{ username: 'ana', at: expect.any(Date) }] })
  // The ids in it are random, so only the values can be looked at.
  const { theme, draft, newer } = await edit(ben)
  expect([theme.values, draft, newer]).toEqual([{}, null, null])
  expect((await edit()).others).toEqual([])
  expect((await core.themes.list(ben, wikiId)).themes[0]!.drafts).toEqual(['ana'])
})

test('a draft without changes is removed', async () => {
  const saved = await save({ bodySize: 19 })
  expect(await save({ bodySize: 17 }, saved)).toBe(0)
  expect((await edit()).draft).toBeNull()
  expect(await save({})).toBe(0)
})

test('a theme that is open twice does not overwrite itself', async () => {
  const first = await save({ bodySize: 19 })
  await save({ bodySize: 20 }, first)
  await expect(save({ bodySize: 21 }, first)).rejects.toEqual(problem('draft-changed', { details: { saved: (await edit()).draft!.saved } }))
  await expect(save({ bodySize: 21 })).rejects.toEqual(problem('draft-changed'))
  expect((await edit()).draft!.values).toEqual({ bodySize: 20 })
  // Someone who starts again gets another number, so a window from before is still told apart.
  await core.themes.discardDraft(ana, wikiId, theme)
  expect(await save({ bodySize: 22 })).not.toBe(first)
  await expect(save({ bodySize: 23 }, first)).rejects.toEqual(problem('draft-changed'))
})

test('wrong values are refused', async () => {
  const version = await base()
  for (const run of [
    (values: object) => core.themes.saveDraft(ana, wikiId, theme, { values: values as {}, base: version, saved: 0 }),
    (values: object) => core.themes.publish(ana, wikiId, theme, { values: values as {}, base: version, note: '' }),
  ]) {
    await expect(run({ ink: 'red' })).rejects.toEqual(problem('invalid', { field: 'ink' }))
    await expect(run({ other: 1 })).rejects.toEqual(problem('invalid'))
  }
  await expect(publish({})).rejects.toEqual(problem('invalid', { field: 'values' }))
  await expect(publish({ bodySize: 20 }, { note: 'x'.repeat(201) })).rejects.toEqual(problem('invalid', { field: 'note' }))
  for (const wrong of ['x', theme]) {
    await expect(core.themes.saveDraft(ana, wikiId, theme, { values: { bodySize: 20 }, base: wrong, saved: 0 })).rejects.toEqual(problem('no-version'))
    await expect(publish({ bodySize: 20 }, { base: wrong })).rejects.toEqual(problem('no-version'))
  }
})

test('someone who started from an older version gets the changes of the other', async () => {
  const before = await base()
  await save({ bodySize: 19, corners: 4 })
  await publish({ bodySize: 21, ink: '#001122' }, {}, ben)
  expect((await edit()).draft).toMatchObject({ values: { bodySize: 19, corners: 4 }, base: before })
  const newer = {
    by: 'ben', versionId: await base(), changed: ['ink', 'bodySize'], values: { bodySize: 19, corners: 4, ink: '#001122' },
    conflicts: [{ setting: 'bodySize', mine: 19, theirs: 21 }],
  }
  expect((await edit()).newer).toEqual(newer)
  expect((await edit(ben)).newer).toBeNull()
  await expect(publish({ bodySize: 19, corners: 4 }, { base: before })).rejects.toEqual(problem('theme-published', { details: newer }))
  expect((await edit()).theme.number).toBe(2)
  expect(await publish({ bodySize: 19, corners: 4, ink: '#001122' })).toEqual({ number: 3 })
})

test('of two who publish at the same moment, one wins', async () => {
  const from = await base()
  expect(await tally(6, (index) => core.themes.publish(index % 2 ? ana : ben, wikiId, theme, { values: { bodySize: 18 + index }, base: from, note: '' }))).toEqual({ ok: 1, 'theme-published': 5 })
  expect((await edit()).theme.number).toBe(2)
})

test('of two who save the same draft at the same moment, one wins', async () => {
  expect(await tally(6, (index) => save({ bodySize: 18 + index }))).toEqual({ ok: 1, 'draft-changed': 5 })
})

test('earlier versions can be seen and brought back', async () => {
  await publish({ bodySize: 20 }, { note: 'Larger' })
  await publish({ bodySize: 20, corners: 5 }, {}, ben)
  expect(await core.themes.versions(ana, wikiId, theme)).toEqual({
    versions: [
      { id: await base(), number: 3, note: '', at: expect.any(Date), author: expect.objectContaining({ name: 'ben' }), values: { bodySize: 20, corners: 5 }, changed: ['corners'] },
      { id: expect.any(String), number: 2, note: 'Larger', at: expect.any(Date), author: expect.objectContaining({ name: 'ana' }), values: { bodySize: 20 }, changed: ['bodySize'] },
      { id: expect.any(String), number: 1, note: '', at: expect.any(Date), author: null, values: {}, changed: [] },
    ],
    more: false,
  })
  await save({ bodySize: 23 })
  expect(await core.themes.bringBack(ana, wikiId, theme, 2)).toEqual({ number: 4 })
  expect(await edit()).toMatchObject({ theme: { number: 4, values: { bodySize: 20 } }, draft: { values: { bodySize: 23 } } })
  expect((await core.themes.versions(ana, wikiId, theme)).versions[0]).toMatchObject({ note: 'Version 2 again', changed: ['corners'] })
  await expect(core.themes.bringBack(ana, wikiId, theme, 2)).rejects.toEqual(problem('invalid'))
  for (const number of [9, 0, 1.5, NaN, 1e12]) await expect(core.themes.bringBack(ana, wikiId, theme, number)).rejects.toEqual(problem('no-version'))
})

test('versions come in parts', async () => {
  const { themeVersions } = schema
  await world.db.insert(themeVersions).values(Array.from({ length: 60 }, (_, index) => ({ themeId: theme, number: index + 2, values: { bodySize: 18 + (index % 2) } })))
  const first = await core.themes.versions(ana, wikiId, theme)
  expect([first.versions.length, first.versions[0]!.number, first.versions.at(-1)!.number, first.more]).toEqual([50, 61, 12, true])
  expect(first.versions.at(-1)!.changed).toEqual(['bodySize'])
  const rest = await core.themes.versions(ana, wikiId, theme, { before: 12 })
  expect([rest.versions.length, rest.versions.at(-1)!.number, rest.more]).toEqual([11, 1, false])
})

test('a draft goes with its theme and its account, and is out of reach without the right to manage', async () => {
  const drafts = () => world.db.$count(schema.themeDrafts)
  await save({ bodySize: 20 }, 0, ben)
  await core.members.setRole(ana, wikiId, ben.accountId, 'member')
  await expect(edit(ben)).rejects.toEqual(problem('not-allowed'))
  expect((await edit()).others).toEqual([])
  expect(await drafts()).toBe(1)
  await core.accounts.remove(ben, PASSWORD)
  expect(await drafts()).toBe(0)

  theme = await core.themes.add(ana, wikiId, { from: 'night', name: 'Night' })
  await save({ bodySize: 20 })
  await core.themes.remove(ana, wikiId, theme)
  expect(await drafts()).toBe(0)
  await expect(edit()).rejects.toEqual(problem('no-theme'))
})

test('a theme of another wiki is not found', async () => {
  const own = theme
  wikiId = (await core.wikis.create(ben, { name: 'Other', address: 'other', preset: 'open' })).id
  const version = (await core.themes.list(ben, wikiId)).themes[0]!.versionId
  for (const run of [
    () => core.themes.edit(ben, wikiId, own), () => core.themes.versions(ben, wikiId, own), () => core.themes.discardDraft(ben, wikiId, own), () => core.themes.bringBack(ben, wikiId, own, 1),
    () => core.themes.saveDraft(ben, wikiId, own, { values: {}, base: version, saved: 0 }), () => core.themes.publish(ben, wikiId, own, { values: {}, base: version, note: '' }),
  ]) await expect(run()).rejects.toEqual(problem('no-theme'))
})

test('images say whether all readers see them', async () => {
  const secret = (await core.pages.create(ana, wikiId, at('secret'), content('x'))).id
  await override(world, wikiId, { page: secret }, { view: 'member' })
  for (const [name, pageId] of [['sky.png', null], ['gone.png', null], ['closed.png', secret]] as const) await core.files.upload(ana, wikiId, { pageId, name, description: '', data: await picture(), replace: false })
  await core.files.delete(ana, (await core.files.find(ana, wikiId, 'gone.png')).id)
  await publish({ bannerImage: 'sky.png' })
  await save({ bannerImage: 'closed.png', logo: 'gone.png', backdropImage: 'never.png' })
  const expected = { 'sky.png': 'ok', 'closed.png': 'limited', 'gone.png': 'missing', 'never.png': 'missing' }
  expect((await edit()).images).toEqual(expected)
  expect(await core.themes.images(ana, wikiId, Object.keys(expected))).toEqual(expected)
  // On a closed wiki it counts who can see the wiki.
  await world.db.update(schema.wikis).set({ permissions: { ...(await world.db.select().from(schema.wikis).where(eq(schema.wikis.id, wikiId)))[0]!.permissions, view: 'member' } as never }).where(eq(schema.wikis.id, wikiId))
  expect((await edit()).images['closed.png']).toBe('ok')
})
