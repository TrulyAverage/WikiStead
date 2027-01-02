import { schema } from '@wikistead/db'
import { afterEach, beforeEach, expect, test } from 'vitest'
import type { Actor, Core } from '../src/index.ts'
import { removeDeletedWikis } from '../src/removal.ts'
import { appoint, at, content, createWorld, PASSWORD, problem, tally, type World } from './setup.ts'

let world: World
let core: Core
let ana: Actor
let ben: Actor
let wikiId: string
beforeEach(async () => {
  world = await createWorld()
  core = world.core
  ana = await world.person('ana')
  wikiId = (await core.wikis.create(ana, { name: 'Skerry', address: 'skerry', preset: 'open' })).id
  ben = await appoint(world, wikiId, await world.person('ben'), 'admin')
})
afterEach(() => world.close())

type Parts = Partial<Awaited<ReturnType<Core['elements']['edit']>>['element']>
const add = (label: string, actor: Actor = ana) => core.elements.add(actor, wikiId, { from: 'empty', label })
const edit = (name: string, actor: Actor = ana) => core.elements.edit(actor, wikiId, name)
const publish = async (name: string, parts: Parts, more: { base?: string; note?: string } = {}, actor: Actor = ana) => {
  const { element } = await edit(name, actor)
  world.pass({ seconds: 1 })
  return core.elements.publish(actor, wikiId, name, { ...element, ...parts, base: more.base ?? element.versionId, note: more.note ?? '' })
}
const save = async (name: string, parts: Parts, actor: Actor = ana) => {
  const { element, draft } = await edit(name, actor)
  return core.elements.saveDraft(actor, wikiId, name, { ...(draft ?? element), ...parts, base: draft?.base ?? element.versionId, saved: draft?.saved ?? 0 })
}
/** A page with elements on it. */
const page = (name: string, ...types: string[]) => core.pages.create(ana, wikiId, at(name), { ...content('x'), document: { version: 1, children: types.map((type) => ({ type: `own:${type}` })) } })
const pagesOf = async (name: string) => (await core.elements.list(ana, wikiId)).elements.find((element) => element.name === name)!.pages
const field = (name: string) => ({ name, label: name, kind: 'text' as const, start: '', help: '', required: false })

test('the whole life of an element', async () => {
  expect(await core.elements.add(ana, wikiId, { from: 'card', label: ' Character card ' })).toBe('character-card')
  const first = await edit('character-card')
  expect(first).toMatchObject({ element: { name: 'character-card', label: 'Character card', number: 1 }, draft: null, newer: null, cssOff: null, others: [], pages: 0, problems: [], hints: [] })
  expect(first.element.fields.map(({ name }) => name)).toEqual(['name', 'portrait', 'side', 'color', 'first-seen', 'link'])

  await save('character-card', { label: 'Person', code: '[nobody]' })
  expect(await edit('character-card')).toMatchObject({ element: { label: 'Character card' }, draft: { label: 'Person', code: '[nobody]' } })
  expect(await edit('character-card', ben)).toMatchObject({ draft: null, others: [{ username: 'ana' }] })
  expect(await publish('character-card', { label: 'Person' }, { note: 'Shorter' })).toEqual({ number: 2, pages: 0 })
  expect(await edit('character-card')).toMatchObject({ element: { label: 'Person', number: 2 }, draft: null })
  const { versions } = await core.elements.versions(ana, wikiId, 'character-card')
  expect(versions).toMatchObject([{ number: 2, note: 'Shorter', author: { name: 'ana' } }, { number: 1 }])
  expect(await core.elements.version(ana, wikiId, 'character-card', 1)).toMatchObject({ current: false, content: { label: 'Character card' }, changed: ['label'] })
  expect(await core.elements.bringBack(ana, wikiId, 'character-card', 1)).toMatchObject({ number: 3 })
  await expect(core.elements.bringBack(ana, wikiId, 'character-card', 1)).rejects.toEqual(problem('invalid'))

  world.pass({ seconds: 1 })
  await core.elements.rename(ana, wikiId, 'character-card', 'person')
  expect((await edit('character-card')).element.name).toBe('person')
  world.pass({ seconds: 1 })
  await core.elements.remove(ana, wikiId, 'person')
  await expect(edit('person')).rejects.toEqual(problem('no-element'))
  expect((await core.elements.named(wikiId, ['person']))('person')).toBeNull()
  world.pass({ seconds: 1 })
  await core.elements.restore(ana, wikiId, 'person')
  expect((await core.elements.named(wikiId, ['character-card']))('character-card')).toMatchObject({ name: 'person', formerNames: ['character-card'] })
  expect((await core.log.list(ana, wikiId, {})).entries.map(({ action }) => action).slice(0, 6)).toEqual(['element-restored', 'element-removed', 'element-renamed', 'element-published', 'element-published', 'element-added'])
})

test('names in code are free, allowed and made up if missing', async () => {
  expect(await add('Card')).toBe('card')
  expect(await add('Card')).toBe('card-2')
  expect(await add('概要')).toBe('element')
  expect(await add('Box')).toBe('box-2')
  const named = (name: string) => core.elements.add(ana, wikiId, { from: 'empty', label: 'X', name })
  await expect(named('card')).rejects.toEqual(problem('invalid', { field: 'name' }))
  await expect(named('Not good')).rejects.toEqual(problem('invalid', { field: 'name' }))
  await expect(core.elements.add(ana, wikiId, { from: '__proto__', label: 'X' })).rejects.toEqual(problem('invalid', { field: 'from' }))
  await core.elements.rename(ana, wikiId, 'card', 'person')
  // Pages may still use the name, so nobody else gets it, but its element can have it back.
  await expect(named('card')).rejects.toEqual(problem('invalid', { field: 'name' }))
  await expect(core.elements.rename(ana, wikiId, 'card-2', 'card')).rejects.toEqual(problem('invalid', { field: 'name' }))
  await core.elements.rename(ana, wikiId, 'person', 'card')
  expect((await core.elements.named(wikiId, ['person']))('person')).toMatchObject({ name: 'card', formerNames: ['person'] })
  await core.elements.remove(ana, wikiId, 'card')
  await expect(named('card')).rejects.toThrow('Restore it')
  for (const name of ["'; drop", 'a\0b', 'x'.repeat(500), '']) await expect(edit(name)).rejects.toEqual(problem('no-element'))
})

test('a draft can have mistakes, but nothing with mistakes is published', async () => {
  const name = await add('Card')
  const wrong: Parts = { label: '', fields: [{ ...field('Not a name') }], code: ':::box\n[nobody]', css: '@import "x";\n' }
  await save(name, wrong)
  const { draft, problems } = await edit(name)
  expect(draft).toMatchObject(wrong)
  expect(new Set(problems.map(({ part }) => part))).toEqual(new Set(['label', 'fields', 'code', 'css']))
  for (const part of ['label', 'fields', 'code', 'css'] as const) await expect(publish(name, { [part]: wrong[part] })).rejects.toMatchObject({ code: 'invalid', field: part })
  expect((await edit(name)).element.number).toBe(1)
  await expect(save(name, { code: 'x'.repeat(100_001) })).rejects.toEqual(problem('invalid', { field: 'code' }))
  await expect(save(name, { css: 'x'.repeat(20_001) })).rejects.toEqual(problem('invalid', { field: 'css' }))
  await expect(publish(name, { fields: Array.from({ length: 31 }, (_, index) => field(`f${index}`)) })).rejects.toEqual(problem('invalid', { field: 'fields' }))
  await core.elements.discardDraft(ana, wikiId, name)
  await expect(publish(name, {})).rejects.toThrow('Nothing is different')
})

test('an element that is open twice does not overwrite itself', async () => {
  const name = await add('Card')
  const { element } = await edit(name)
  const input = { ...element, base: element.versionId }
  const { saved } = await core.elements.saveDraft(ana, wikiId, name, { ...input, about: 'a', saved: 0 })
  await expect(core.elements.saveDraft(ana, wikiId, name, { ...input, about: 'b', saved: 0 })).rejects.toEqual(problem('draft-changed', { details: { saved } }))
  expect(await core.elements.saveDraft(ana, wikiId, name, { ...input, saved })).toEqual({ saved: 0 })
  expect((await edit(name)).draft).toBeNull()
})

test('the changes of two admins are joined, or one of them has to choose', async () => {
  const name = await add('Card')
  await save(name, { css: '.a { top: 0 }\n', about: 'mine' })
  await publish(name, { fields: [field('side')], code: '[side]\n' }, {}, ben)
  const joined = await core.elements.review(ana, wikiId, name)
  expect(joined).toMatchObject({ newer: { by: 'ben', conflicts: [], content: { css: '.a { top: 0 }\n', about: 'mine', code: '[side]\n' } }, changed: ['about', 'css'], removedFields: [] })
  const { base, saved: _, ...mine } = (await edit(name)).draft!
  await expect(publish(name, mine, { base })).rejects.toMatchObject({ code: 'element-published', details: { conflicts: [], content: joined.newer!.content } })
  await publish(name, { css: '.b { top: 0 }\n' }, {}, ben)
  expect((await core.elements.review(ana, wikiId, name)).newer).toMatchObject({ conflicts: ['css'], content: { css: '.a { top: 0 }\n' }, theirs: { css: '.b { top: 0 }\n' } })
})

test('removed fields are named before publishing', async () => {
  const name = await add('Card')
  await publish(name, { fields: [field('side'), field('age')] })
  for (const [title, settings] of [['a', { side: 'x' }], ['b', { age: '3' }]] as const) await core.pages.create(ana, wikiId, at(title), { ...content('x'), document: { version: 1, children: [{ type: 'quote', children: [{ type: `own:${name}`, settings }] }] } })
  await core.elements.rename(ana, wikiId, name, 'person')
  await save(name, { fields: [field('age')] })
  expect((await core.elements.review(ana, wikiId, name)).removedFields).toEqual([{ name: 'side', label: 'side', pages: 1 }])
  const { before, after } = await core.elements.review(ana, wikiId, name)
  expect(before.template).toMatchObject({ name: 'shown-before-publishing', formerNames: ['person'] })
  expect(after?.template.fields).toHaveLength(1)
})

test('no element contains itself', async () => {
  for (const label of ['One', 'Two', 'Three']) await add(label)
  await publish('one', { code: '::two\n' })
  await publish('two', { code: '::three\n' })
  for (const code of ['::three\n', '::two\n', '::one\n']) await expect(publish('three', { code })).rejects.toThrow('contain itself')
  // Going through a former name is no way around it.
  await core.elements.rename(ana, wikiId, 'one', 'uno')
  await expect(publish('three', { code: '::uno\n' })).rejects.toThrow('contain itself')
  // Nor is going back to a version from before.
  await publish('two', { code: 'x\n' })
  await publish('three', { code: '::uno\n' })
  await expect(core.elements.bringBack(ana, wikiId, 'two', 2)).rejects.toEqual(problem('element-circle'))
})

test('no circle arises when two people publish at the same time', async () => {
  for (const label of ['One', 'Two']) await add(label)
  const inputs = await Promise.all(['one', 'two'].map(async (name, index) => ({ name, input: { ...(await edit(name)).element, code: `::${index ? 'one' : 'two'}\n` } })))
  const counts = await tally(2, (index) => core.elements.publish(index ? ben : ana, wikiId, inputs[index]!.name, { ...inputs[index]!.input, base: inputs[index]!.input.versionId, note: '' }))
  expect(counts).toEqual({ ok: 1, invalid: 1 })
})

test('pages are counted, also through other elements', async () => {
  for (const label of ['Inner', 'Outer', 'Alone']) await add(label)
  await publish('outer', { code: '::inner\n' })
  const { id } = await page('first', 'outer', 'outer')
  await page('second', 'inner', 'outer')
  expect([await pagesOf('inner'), await pagesOf('outer'), await pagesOf('alone')]).toEqual([2, 2, 0])
  await core.elements.rename(ana, wikiId, 'outer', 'around')
  expect(await pagesOf('around')).toBe(2)
  expect((await publish('inner', { code: 'y\n' })).pages).toBe(2)
  await core.pages.save(ana, id, { ...content('plain'), base: 1 })
  expect(await pagesOf('inner')).toBe(1)
  await core.history.restore(ana, id, 1, { summary: '', base: 2 })
  expect(await pagesOf('inner')).toBe(2)
  await core.pages.delete(ana, id, '')
  expect([await pagesOf('inner'), await pagesOf('around')]).toEqual([1, 1])
})

test('what a page needs comes with what is in it', async () => {
  for (const label of ['A1', 'B1', 'C1']) await add(label)
  const names = (await core.elements.list(ana, wikiId)).elements.map(({ name }) => name)
  expect(names).toEqual(['a1', 'b1', 'c1'])
  await publish('b1', { code: '::c1\n', css: '.x { top: 0 }\n' })
  await publish('a1', { code: '::b1\n' })
  const find = await core.elements.named(wikiId, ['a1', 'nothing'])
  expect([find('a1')?.css, find('b1')?.css, find('c1')?.name, find('nothing')]).toEqual([false, true, 'c1', null])
  expect((await core.elements.all(wikiId)).map(({ name }) => name)).toEqual(['a1', 'b1', 'c1'])
  const other = (await core.wikis.create(ana, { name: 'Other', address: 'other', preset: 'open' })).id
  expect((await core.elements.named(other, ['a1']))('a1')).toBeNull()
  expect(await core.elements.css(other, find('b1')!.versionId, 'b1')).toBeNull()
})

test('the style sheet of an element stays inside it', async () => {
  const name = await add('Card')
  await publish(name, { css: 'p, .ws-title { color: red }\n' })
  const { versionId } = (await core.elements.named(wikiId, [name]))(name)!
  const { css } = (await core.elements.css(wikiId, versionId, name))!
  expect(css).toContain('.ws-in-card')
  expect(css).toContain('color:red')
  expect(await core.elements.css(wikiId, versionId, 'x}y')).toBeNull()
  expect(await core.elements.css(wikiId, 'nonsense', name)).toBeNull()
  await core.operator.appoint('ana', true)
  await core.operator.switchCssOff({ ...ana, operator: true }, wikiId, 'x')
  expect(await core.elements.css(wikiId, versionId, name)).toEqual({ css: '', off: true })
  expect((await core.elements.named(wikiId, [name]))(name)!.css).toBe(false)
})

test('a wiki can have 200 elements, also when two people add the last one', async () => {
  const [source] = await world.db.insert(schema.elements).values(Array.from({ length: 199 }, (_, index) => ({ wikiId, name: `e-${index}`, versionId: crypto.randomUUID() }))).returning({ id: schema.elements.id })
  expect(source).toBeDefined()
  expect(await tally(2, (index) => add('Card', index ? ben : ana))).toEqual({ ok: 1, 'element-limit': 1 })
})

test('a deleted element is gone after 30 days, and its name is free', async () => {
  await add('Card')
  await core.elements.remove(ana, wikiId, 'card')
  world.pass({ days: 29 })
  await core.cleanUp()
  expect((await core.elements.list(ana, wikiId)).elements).toMatchObject([{ name: 'card', deleted: { at: expect.any(Date) } }])
  world.pass({ days: 2 })
  await core.cleanUp()
  expect((await core.elements.list(ana, wikiId)).elements).toEqual([])
  expect(await add('Card')).toBe('card')
})

test('a wiki that is removed takes its elements along', async () => {
  const name = await add('Card')
  await save(name, { about: 'x' })
  await publish(name, { about: 'y' }, {}, ben)
  await core.elements.rename(ana, wikiId, name, 'person')
  await core.wikis.delete(ana, wikiId, { address: 'skerry', password: PASSWORD })
  world.pass({ days: 40 })
  await removeDeletedWikis(world.context as never)
  for (const table of [schema.elements, schema.elementVersions, schema.elementDrafts, schema.elementNames]) expect(await world.db.select().from(table)).toEqual([])
})
