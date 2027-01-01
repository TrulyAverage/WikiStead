import { afterEach, beforeEach, expect, test } from 'vitest'
import { type Actor, type Core, checkMenu } from '../src/index.ts'
import { cast, createWorld, problem, type World } from './setup.ts'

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

const USUAL = [{ label: 'Pages', to: '/-/pages' }, { label: 'Recent changes', to: '/-/changes' }, { label: 'Members', to: '/-/members' }]
const link = (to: string, label = 'A link') => ({ label, to })
const shown = async () => (await core.wikis.open(null, wikiId)).menu

test('a wiki starts with the usual menu and can have its own', async () => {
  expect(await shown()).toEqual(USUAL)
  expect(await core.menu.read(ana, wikiId)).toEqual({ entries: USUAL, usual: true, version: 1 })
  const entries = [link(' Guide: First Steps ', ' Start '), { label: 'More', links: [link('/'), link('/tides'), link('https://example.org/a?b#c'), link('/-/tags/sea')] }]
  await core.menu.save(ana, wikiId, entries, 1)
  const stored = [link('guide:first-steps', 'Start'), { label: 'More', links: [link('home'), link('tides'), link('https://example.org/a?b#c'), link('/-/tags/sea')] }]
  expect(await shown()).toEqual(stored)
  expect(await core.menu.read(ana, wikiId)).toEqual({ entries: stored, usual: false, version: 2 })
  await core.menu.save(ana, wikiId, stored, 2)
  await core.menu.save(ana, wikiId, [], 2)
  expect(await shown()).toEqual([])
  await core.menu.save(ana, wikiId, null, 3)
  expect(await shown()).toEqual(USUAL)
  expect((await core.log.list(ana, wikiId, {})).entries.map(({ action }) => action)).toEqual(['menu', 'menu', 'menu'])
})

test('links lead to this wiki or to secure addresses', () => {
  for (const to of ['javascript:alert(1)', ' JavaScript:alert(1)', 'http://example.org', 'data:text/html,x', '//example.org', '/-//example.org', '/-/../x', '/-/%2e%2e/x', '/-\\example.org', 'https://', 'https://user:secret@example.org', 'a b:c d:e', '', '/-/a b\nc', `https://example.org/${'x'.repeat(500)}`]) {
    expect(() => checkMenu([link('home'), { label: 'Ports', links: [link('home'), link(to, 'North')] }]), to).toThrow(problem('invalid', { field: 'to-3', message: expect.stringContaining('"North"') }))
  }
})

test('labels are needed, groups are not empty and hold no groups', () => {
  expect(() => checkMenu([link('home', ' ')])).toThrow(problem('invalid', { field: 'label-0' }))
  expect(() => checkMenu([link('home', 'x'.repeat(61))])).toThrow(problem('invalid', { field: 'label-0' }))
  expect(() => checkMenu([link('home'), { label: 'Ports', links: [] }])).toThrow(problem('invalid', { field: 'label-1', message: expect.stringContaining('"Ports"') }))
  expect(() => checkMenu([{ label: 'Ports', links: [{ label: 'North', links: [link('home')] }] }])).toThrow(problem('invalid', { message: expect.stringContaining('"North"') }))
  for (const odd of [7, 'x', {}, [7], [null], [{ label: 7, to: 'home' }], [{ label: 'x' }], [{ label: 'x', links: 'y' }]]) expect(() => checkMenu(odd)).toThrow(problem('invalid'))
})

test('a menu has at most 60 links', () => {
  const links = Array.from({ length: 59 }, () => link('home'))
  expect(checkMenu([link('home'), { label: 'All', links }])).toHaveLength(2)
  expect(() => checkMenu([link('home'), link('home'), { label: 'All', links }])).toThrow(problem('invalid', { message: expect.stringContaining('60') }))
})

test('nobody overwrites a menu unseen', async () => {
  await core.menu.save(ana, wikiId, [link('home')], 1)
  await expect(core.menu.save(ana, wikiId, [link('tides')], 1)).rejects.toEqual(problem('settings-changed', { details: { entries: [link('home')], version: 2 } }))
})

test('only people who manage the wiki can change it', async () => {
  const people = await cast(world, wikiId)
  for (const role of ['visitor', 'user', 'member', 'trusted', 'moderator'] as const) {
    await expect(core.menu.save(people[role], wikiId, [], 1)).rejects.toEqual(problem(role === 'visitor' ? 'signed-out' : 'not-allowed'))
    await expect(core.menu.read(people[role], wikiId)).rejects.toEqual(problem(role === 'visitor' ? 'signed-out' : 'not-allowed'))
  }
  await core.menu.save(people.admin!, wikiId, [], 1)
})
