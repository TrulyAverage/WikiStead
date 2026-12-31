import { afterEach, beforeEach, expect, test } from 'vitest'
import type { Actor } from '../src/index.ts'
import sharp from 'sharp'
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

test('the editor learns only about pages and images someone may see', async () => {
  const { pages, files, lookUp } = world.core
  const open = (await pages.create(ana, wikiId, at('open'), content('a'))).id
  const secret = (await pages.create(ana, wikiId, at('secret'), content('a'))).id
  await override(world, wikiId, { page: secret }, { view: 'admin' })
  const data = await sharp({ create: { width: 30, height: 20, channels: 3, background: 'teal' } }).png().toBuffer()
  for (const [pageId, name] of [[open, 'open.png'], [secret, 'secret.png']]) await files.upload(ana, wikiId, { pageId: pageId!, name: name!, description: '', data, replace: false })
  const names = { pages: [at('open'), at('secret'), at('nothing')], images: ['open.png', 'secret.png', 'nothing.png'] }

  const forBea = await lookUp(bea, wikiId, names)
  expect([...forBea.pages]).toEqual(['open'])
  expect([...forBea.images.keys()]).toEqual(['open.png'])
  expect(forBea.images.get('open.png')).toMatchObject({ width: 30, height: 20 })
  const forAna = await lookUp(ana, wikiId, names)
  expect([...forAna.pages].sort()).toEqual(['open', 'secret'])
  expect(forAna.images.size).toBe(2)
  await expect(lookUp(null, wikiId, names)).rejects.toEqual(problem('signed-out'))
})

test('looking up has a limit', async () => {
  const names = { pages: [at('open')], images: [] }
  for (let time = 0; time < 120; time++) await world.core.lookUp(bea, wikiId, names)
  await expect(world.core.lookUp(bea, wikiId, names)).rejects.toEqual(problem('too-many-attempts'))
})
