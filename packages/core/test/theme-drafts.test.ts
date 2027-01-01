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
  (await core.themes.saveDraft(actor, wikiId, theme, { values, css: '', base: await base(), saved })).saved
/** Saves a draft with CSS over the one before. */
const write = async (css: string, values: Record<string, string | number | boolean> = {}) =>
  core.themes.saveDraft(ana, wikiId, theme, { values, css, base: await base(), saved: (await edit()).draft?.saved ?? 0 })
const publish = async (values: Record<string, string | number | boolean>, more: { note?: string; base?: string; css?: string } = {}, actor: Actor = ana) => {
  world.pass({ seconds: 1 })
  return core.themes.publish(actor, wikiId, theme, { values, css: more.css ?? '', base: more.base ?? await base(), note: more.note ?? '' })
}

test('a draft is there for its author until it is published or thrown away', async () => {
  expect(await edit()).toEqual({ theme: { id: theme, name: 'Standard', versionId: expect.any(String), number: 1, values: {}, css: '' }, draft: null, newer: null, cssOff: null, others: [], images: {}, problems: [], cssImages: [], sets: [] })
  const saved = await save({ bodySize: 19, ink: '#001122', corners: 0 })
  expect((await edit()).draft).toEqual({ values: { bodySize: 19, ink: '#001122' }, css: '', base: await base(), saved })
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
    (values: object) => core.themes.saveDraft(ana, wikiId, theme, { values: values as {}, css: '', base: version, saved: 0 }),
    (values: object) => core.themes.publish(ana, wikiId, theme, { values: values as {}, css: '', base: version, note: '' }),
  ]) {
    await expect(run({ ink: 'red' })).rejects.toEqual(problem('invalid', { field: 'ink' }))
    await expect(run({ other: 1 })).rejects.toEqual(problem('invalid'))
  }
  await expect(publish({})).rejects.toEqual(problem('invalid', { field: 'values' }))
  await expect(publish({ bodySize: 20 }, { note: 'x'.repeat(201) })).rejects.toEqual(problem('invalid', { field: 'note' }))
  for (const wrong of ['x', theme]) {
    await expect(core.themes.saveDraft(ana, wikiId, theme, { values: { bodySize: 20 }, css: '', base: wrong, saved: 0 })).rejects.toEqual(problem('no-version'))
    await expect(publish({ bodySize: 20 }, { base: wrong })).rejects.toEqual(problem('no-version'))
  }
})

test('someone who started from an older version gets the changes of the other', async () => {
  const before = await base()
  await save({ bodySize: 19, corners: 4 })
  await publish({ bodySize: 21, ink: '#001122' }, {}, ben)
  expect((await edit()).draft).toMatchObject({ values: { bodySize: 19, corners: 4 }, base: before })
  const newer = {
    by: 'ben', versionId: await base(), changed: ['ink', 'bodySize'], values: { bodySize: 19, corners: 4, ink: '#001122' }, css: '',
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
  expect(await tally(6, (index) => core.themes.publish(index % 2 ? ana : ben, wikiId, theme, { values: { bodySize: 18 + index }, css: '', base: from, note: '' }))).toEqual({ ok: 1, 'theme-published': 5 })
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
      { id: await base(), number: 3, note: '', at: expect.any(Date), author: expect.objectContaining({ name: 'ben' }), values: { bodySize: 20, corners: 5 }, css: false, changed: ['corners'] },
      { id: expect.any(String), number: 2, note: 'Larger', at: expect.any(Date), author: expect.objectContaining({ name: 'ana' }), values: { bodySize: 20 }, css: false, changed: ['bodySize'] },
      { id: expect.any(String), number: 1, note: '', at: expect.any(Date), author: null, values: {}, css: false, changed: [] },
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

const saveCss = async (css: string, saved = 0, actor: Actor = ana) => (await core.themes.saveDraft(actor, wikiId, theme, { values: {}, css, base: await base(), saved })).saved
const publishCss = async (css: string, more: { base?: string; values?: object } = {}, actor: Actor = ana) =>
  core.themes.publish(actor, wikiId, theme, { values: (more.values ?? {}) as {}, css, base: more.base ?? await base(), note: '' })
const sheet = async (part?: 'all' | 'controls' | 'sample' | 'preview') => (await core.themes.css(wikiId, await base(), part))?.css

test('a theme has CSS of its own, which only counts on pages', async () => {
  const css = '.ws-box { color: red; background: url(sea.png) } h2 { font-family: Fraunces }'
  await publishCss(css, { values: { bodySize: 20 } })
  expect((await edit()).theme).toMatchObject({ number: 2, css, values: { bodySize: 20 } })
  expect(await sheet()).toContain('--ws-body-size: 1.25rem')
  expect(await sheet()).toContain(':is(.ws-frame,#ws-css) .ws-box{color:red;background:url("/-/theme/image/sea.png")}')
  expect(await sheet()).toMatch(/@font-face[^}]*WS Fraunces/)
  expect(await sheet('controls')).toBe('.ws-area { --ws-body-size: 1.25rem; }\n')
  const id = await base()
  expect(await sheet('sample')).toBe(`.ws-area.sample-${id} { --ws-body-size: 1.25rem; }\n`)
  expect(await sheet('preview')).toContain(`:is(.ws-frame.sample-${id},#ws-css) .ws-box{`)
  expect((await core.wikis.open(null, wikiId)).look).toMatchObject({ css: id, own: true })
  expect((await core.themes.list(ana, wikiId)).themes[0]).toMatchObject({ css: true })
  // A theme can have nothing but CSS.
  await publishCss('p { top: 0 }')
  expect((await core.wikis.open(null, wikiId)).look).toMatchObject({ css: await base(), own: true })
  expect(await sheet('controls')).toBe('')
})

test('CSS with a mistake can be a draft but is not published', async () => {
  const css = 'p { color: red }\nb { color'
  const saved = await saveCss(css)
  expect((await edit()).draft!.css).toBe(css)
  await expect(publishCss(css)).rejects.toEqual(problem('invalid', { field: 'css', details: { line: 2, column: 3 } }))
  await expect(publishCss(css)).rejects.toThrow('Line 2: ')
  expect((await edit()).draft).toMatchObject({ css, saved })
  for (const wrong of ['x'.repeat(100_001), 'é'.repeat(50_001), 5 as never, undefined as never]) {
    await expect(saveCss(wrong, saved)).rejects.toEqual(problem('invalid', { field: 'css' }))
    await expect(publishCss(wrong)).rejects.toEqual(problem('invalid', { field: 'css' }))
  }
  // Forms send other line ends, and not every character can be stored.
  await saveCss('a\r\nb\0\ud800', saved)
  expect((await edit()).draft!.css).toBe('a\nb\ufffd\ufffd')
})

test('CSS alone is a change, and blank CSS is none', async () => {
  const saved = await saveCss('p { top: 0 }')
  expect(saved).toBeGreaterThan(0)
  expect(await saveCss(' \r\n ', saved)).toBe(0)
  await expect(publishCss(' \n')).rejects.toEqual(problem('invalid', { field: 'values' }))
  await publishCss('p { top: 0 }')
  expect((await core.themes.versions(ana, wikiId, theme)).versions.map(({ css, changed }) => [css, changed])).toEqual([[true, ['css']], [false, []]])
  await expect(publishCss('p { top: 0 }')).rejects.toEqual(problem('invalid', { field: 'values' }))
  expect(await core.themes.bringBack(ana, wikiId, theme, 1)).toEqual({ number: 3 })
  expect((await edit()).theme.css).toBe('')
})

test('two people can change the controls and the CSS at the same time', async () => {
  const before = await base()
  await save({ bodySize: 19 })
  await publishCss('p { top: 0 }', {}, ben)
  expect((await edit()).newer).toMatchObject({ values: { bodySize: 19 }, css: 'p { top: 0 }', changed: ['css'], conflicts: [] })
  await core.themes.saveDraft(ana, wikiId, theme, { values: {}, css: 'p { top: 1px }', base: before, saved: (await edit()).draft!.saved })
  expect((await edit()).newer!.conflicts).toEqual([{ setting: 'css', mine: 'p { top: 1px }', theirs: 'p { top: 0 }' }])
})

test('an earlier version comes back although its CSS is no longer allowed', async () => {
  await world.db.insert(schema.themeVersions).values({ themeId: theme, number: 2, values: {}, css: '@import "x"; p { top: 0 }' })
  await publish({ bodySize: 20 }).catch(() => {})
  await world.db.update(schema.themeVersions).set({ number: 3 }).where(eq(schema.themeVersions.id, await base()))
  expect(await core.themes.bringBack(ana, wikiId, theme, 2)).toEqual({ number: 4 })
  expect((await edit()).theme.css).toContain('@import')
  expect(await sheet()).toBe(':is(.ws-frame,#ws-css) p{top:0}\n')
})

test('someone who writes CSS gets its mistakes, its images and its style sheet', async () => {
  const css = '.ws-page { background: url(never.png);\n  color: url(http://x/); top: 0 }'
  await write(css, { bodySize: 20 })
  const { problems, cssImages, images } = await edit()
  expect(problems).toEqual([{ line: 2, column: expect.any(Number), message: expect.any(String) }])
  expect(cssImages).toEqual(['never.png'])
  expect(images).toEqual({ 'never.png': 'missing' })
  const own = await core.themes.draftCss(ana, wikiId, theme)
  expect(own).toContain('.ws-area.draft')
  expect(own).toMatch(/:is\(\.ws-frame\.draft,#ws-css\) \.ws-page\{[^}]*top:0/)
  await expect(core.themes.draftCss(null, wikiId, theme)).rejects.toThrow()
  expect(await core.themes.draftCss(ben, wikiId, theme)).not.toContain('never.png')
})

test('the screen for publishing shows which lines change', async () => {
  const lines = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => `.a${from + index} { top: 0 }`).join('\n')
  await publish({}, { css: `${lines(1, 20)}\n` })
  await write(`${lines(1, 9)}\n.b { top: 0 }\n${lines(11, 20)}\n`)
  expect((await core.themes.review(ana, wikiId, theme)).lines).toEqual([
    { kind: 'same', line: 8, text: '.a8 { top: 0 }' }, { kind: 'same', line: 9, text: '.a9 { top: 0 }' },
    { kind: 'removed', line: 10, text: '.a10 { top: 0 }' }, { kind: 'added', line: 10, text: '.b { top: 0 }' },
    { kind: 'same', line: 11, text: '.a11 { top: 0 }' }, { kind: 'same', line: 12, text: '.a12 { top: 0 }' },
  ])
  await write(`${lines(1, 20)}\n`, { bodySize: 20 })
  expect((await core.themes.review(ana, wikiId, theme)).lines).toEqual([])
  // Two texts with nothing in common are shown as a whole.
  await write(lines(1000, 2500))
  expect((await core.themes.review(ana, wikiId, theme)).lines).toBeNull()
})

test('a theme of another wiki is not found', async () => {
  const own = theme
  wikiId = (await core.wikis.create(ben, { name: 'Other', address: 'other', preset: 'open' })).id
  const version = (await core.themes.list(ben, wikiId)).themes[0]!.versionId
  for (const run of [
    () => core.themes.edit(ben, wikiId, own), () => core.themes.versions(ben, wikiId, own), () => core.themes.discardDraft(ben, wikiId, own), () => core.themes.bringBack(ben, wikiId, own, 1),
    () => core.themes.saveDraft(ben, wikiId, own, { values: {}, css: '', base: version, saved: 0 }), () => core.themes.publish(ben, wikiId, own, { values: {}, css: '', base: version, note: '' }),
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
  const css = '.ws-area { background: url(never.png) }'
  const values = { bannerImage: 'closed.png', logo: 'gone.png', backdropImage: 'sky.png' }
  expect(await core.themes.images(ana, wikiId, { values, css })).toEqual({ images: expected, cssImages: ['never.png'] })
  // On a closed wiki it counts who can see the wiki.
  await world.db.update(schema.wikis).set({ permissions: { ...(await world.db.select().from(schema.wikis).where(eq(schema.wikis.id, wikiId)))[0]!.permissions, view: 'member' } as never }).where(eq(schema.wikis.id, wikiId))
  expect((await edit()).images['closed.png']).toBe('ok')
})
