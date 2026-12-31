import { afterEach, beforeEach, expect, test } from 'vitest'
import type { Actor } from '../src/index.ts'
import { appoint, at, content, createWorld, override, problem, type World } from './setup.ts'

let world: World
let ana: Actor
let bea: Actor
let wikiId: string
beforeEach(async () => {
  world = await createWorld()
  ana = await world.person('ana')
  wikiId = (await world.core.wikis.create(ana, { name: 'Skerry', address: 'skerry', preset: 'members' })).id
  bea = await appoint(world, wikiId, await world.person('bea'), 'member')
})
afterEach(() => world.close())

const create = async (path: string, title: string) => (await world.core.pages.create(ana, wikiId, at(path), content('a', { title }))).id
const suggest = async (text: string, actor: Actor | null = bea) => (await world.core.pages.suggest(actor, wikiId, text)).map(({ title }) => title)

test('pages are found by a part of their title or address', async () => {
  await create('tides', 'High water')
  await create('guide:boats', 'All boats')
  await create('boat-times', 'When boats leave')
  await create('half', '50% off')
  await create('snake', 'Snake_case')
  expect(await suggest('BOAT')).toEqual(['When boats leave', 'All boats'])
  expect(await suggest('tides')).toEqual(['High water'])
  expect(await suggest('guide:b')).toEqual(['All boats'])
  expect(await suggest('%')).toEqual(['50% off'])
  expect(await suggest('_')).toEqual(['Snake_case'])
  expect(await suggest('\\')).toEqual([])
  expect(await suggest('  ')).toEqual([])
  for (let number = 0; number < 12; number++) await create(`page-${number}`, `Many ${number}`)
  expect(await suggest('many')).toHaveLength(10)
})

test('hidden and deleted pages are never suggested', async () => {
  const secret = await create('secret', 'Secret plan')
  const gone = await create('gone', 'Secret, but gone')
  await override(world, wikiId, { page: secret }, { view: 'admin' })
  await world.core.pages.delete(ana, gone, '')
  expect(await suggest('Secret plan')).toEqual([])
  expect(await suggest('secret')).toEqual([])
  expect(await suggest('secret', ana)).toEqual(['Secret plan'])
  await expect(suggest('secret', null)).rejects.toEqual(problem('signed-out'))
})
