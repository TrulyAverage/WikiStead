import { schema } from '@wikistead/db'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { type Actor, PRESETS } from '../src/index.ts'
import { at, content, createWorld, problem, tally, type World } from './setup.ts'

let world: World
beforeEach(async () => { world = await createWorld() })
afterEach(() => world.close())

const create = (actor: Actor, address = 'skerry', preset: 'open' | 'members' | 'private' = 'members') =>
  world.core.wikis.create(actor, { name: `The ${address}`, address, preset })

describe('creating a wiki', () => {
  test('makes the creator its owner', async () => {
    const ana = await world.person('ana')
    const wiki = await create(ana, 'Harrow-Skerry')
    expect(wiki).toMatchObject({ address: 'harrow-skerry', status: 'active', license: 'cc-by-sa-4.0' })
    expect(await world.core.wikis.find('harrow-skerry')).toEqual({ id: wiki.id, address: 'harrow-skerry', status: 'active', license: 'cc-by-sa-4.0' })
    expect(await world.core.wikis.open(ana, wiki.id)).toMatchObject({ name: 'The Harrow-Skerry', role: 'owner', joinPolicy: 'request', can: { manage: true } })
    expect(await world.core.wikis.mine(ana)).toEqual([{ id: expect.any(String), deleted: null, address: 'harrow-skerry', name: 'The Harrow-Skerry', role: 'owner', status: 'active' }])
  })

  test('checks address, name and preset', async () => {
    const ana = await world.person('ana')
    for (const address of ['ab', 'a'.repeat(41), 'www', 'api', 'a--b', 'xn--80ak6aa92e', '-abc', 'abc-', 'a.b', 'a b', 'ünder', '']) {
      await expect(world.core.wikis.create(ana, { name: 'X', address, preset: 'open' }), address).rejects.toEqual(problem('invalid', { field: 'address' }))
    }
    for (const name of ['', '  ', 'x'.repeat(81), 'a\nb', 'a\u0000b', '\ud800']) {
      await expect(world.core.wikis.create(ana, { name, address: 'skerry', preset: 'open' }), JSON.stringify(name)).rejects.toEqual(problem('invalid', { field: 'name' }))
    }
    await expect(world.core.wikis.create(ana, { name: 'X', address: 'skerry', preset: 'constructor' as never })).rejects.toEqual(problem('invalid', { field: 'preset' }))
  })

  test('gives an address to one of many', async () => {
    const people = await Promise.all(['ana', 'bob', 'cleo', 'dov'].map((name) => world.person(name)))
    expect(await tally(12, (i) => create(people[i % 4]!))).toEqual({ ok: 1, 'address-taken': 11 })
  })

  test('needs a confirmed address and respects the limit', async () => {
    await expect(create(await world.person('bob', { confirmed: false }))).rejects.toEqual(problem('unverified'))
    const ana = await world.person('ana')
    expect(await tally(9, (i) => create(ana, `wiki-${i}`))).toEqual({ ok: 5, 'wiki-limit': 4 })
  })

  test('can need approval', async () => {
    const strict = await createWorld({ approveWikis: true })
    const [ana, bob] = [await strict.person('ana'), await strict.person('bob')]
    await strict.person('olga')
    await strict.core.operator.appoint('olga', true)
    const olga = (await strict.signIn('olga')).actor
    const wiki = await strict.core.wikis.create(ana, { name: 'Skerry', address: 'skerry', preset: 'open' })
    expect(wiki.status).toBe('pending')
    expect(await strict.core.wikis.open(ana, wiki.id)).toMatchObject({ status: 'pending', role: 'owner' })
    const hidden = await strict.core.wikis.open(bob, wiki.id).catch((error) => error)
    expect(hidden).toEqual(problem('wiki-pending'))
    expect(JSON.stringify([hidden, hidden.message])).not.toContain('Skerry')
    await expect(strict.core.members.join(bob, wiki.id)).rejects.toEqual(problem('wiki-pending'))
    await expect(strict.core.members.invite(ana, wiki.id)).rejects.toEqual(problem('wiki-pending'))

    await expect(strict.core.operator.pending(ana)).rejects.toEqual(problem('not-allowed'))
    expect(await strict.core.operator.pending(olga)).toEqual([expect.objectContaining({ address: 'skerry', name: 'Skerry', createdBy: 'ana' })])
    await strict.core.operator.approve(olga, wiki.id)
    expect(await strict.core.wikis.open(bob, wiki.id)).toMatchObject({ status: 'active', role: 'user' })
    await expect(strict.core.operator.decline(olga, wiki.id)).rejects.toEqual(problem('no-wiki'))

    const second = await strict.core.wikis.create(ana, { name: 'Two', address: 'two-locks', preset: 'open' })
    await strict.core.operator.decline(olga, second.id)
    expect(await strict.core.wikis.find('two-locks')).toBeNull()
    await strict.close()
  })

  test('in single-wiki mode only an operator can, once', async () => {
    const single = await createWorld({ singleWiki: true })
    const ana = await single.person('ana')
    await expect(single.core.wikis.create(ana, { name: 'Skerry', address: '', preset: 'open' })).rejects.toEqual(problem('not-allowed'))
    expect(await single.core.wikis.only()).toBeNull()
    await single.core.operator.appoint('ana', true)
    const operator = (await single.signIn('ana')).actor
    expect(await tally(3, () => single.core.wikis.create(operator, { name: 'Skerry', address: '', preset: 'open' }))).toEqual({ ok: 1, 'not-allowed': 2 })
    expect((await single.core.wikis.only())?.status).toBe('active')
    await single.close()
  })
})

describe('settings', () => {
  const settings = (more: object = {}) => ({
    name: 'Skerry', description: 'An island', lettering: 'wide', license: 'cc-by-4.0', joinPolicy: 'automatic', approvals: 5, permissions: PRESETS.open.permissions, version: 1, ...more,
  })

  test('are saved and logged', async () => {
    const ana = await world.person('ana')
    const { id } = await create(ana)
    await world.core.wikis.updateSettings(ana, id, settings())
    expect(await world.core.wikis.open(null, id)).toMatchObject({ name: 'Skerry', description: 'An island', lettering: 'wide', joinPolicy: 'automatic' })
    expect(await world.db.select().from(schema.moderationLog)).toEqual([
      expect.objectContaining({ action: 'settings', actorId: ana.accountId, details: expect.objectContaining({ name: ['The skerry', 'Skerry'], approvals: [0, 5] }) }),
    ])
  })

  test('include the license of the content', async () => {
    const ana = await world.person('ana')
    const { id, license } = await create(ana)
    expect(license).toBe('cc-by-sa-4.0')
    await world.core.wikis.updateSettings(ana, id, settings({ license: 'cc0-1.0' }))
    expect(await world.core.wikis.find('skerry')).toMatchObject({ license: 'cc0-1.0' })
    const other = await world.core.wikis.create(ana, { name: 'Other', address: 'other', preset: 'open', license: 'all-rights-reserved' })
    expect(other.license).toBe('all-rights-reserved')
    await expect(world.core.wikis.create(ana, { name: 'Third', address: 'third', preset: 'open', license: 'mine' })).rejects.toEqual(problem('invalid', { field: 'license' }))
  })

  test('refuse invalid values', async () => {
    const ana = await world.person('ana')
    const { id } = await create(ana)
    const wrong: [string, object][] = [
      ['name', { name: '' }], ['description', { description: 'x'.repeat(301) }], ['lettering', { lettering: 'comic' }],
      ['joinPolicy', { joinPolicy: 'never' }], ['approvals', { approvals: 51 }], ['approvals', { approvals: -1 }], ['approvals', { approvals: 1.5 }], ['edit', { permissions: { ...PRESETS.open.permissions, edit: 'visitor' } }],
    ]
    for (const [field, more] of wrong) {
      await expect(world.core.wikis.updateSettings(ana, id, settings(more)), field).rejects.toEqual(problem('invalid', { field }))
    }
  })

  test('do not overwrite changes made meanwhile', async () => {
    const ana = await world.person('ana')
    const { id } = await create(ana)
    expect(await tally(5, (i) => world.core.wikis.updateSettings(ana, id, settings({ name: `Name ${i}` })))).toEqual({ ok: 1, 'settings-changed': 4 })
    await expect(world.core.wikis.updateSettings(ana, id, settings())).rejects.toEqual(problem('settings-changed', { details: expect.objectContaining({ version: 2 }) }))
  })
})

describe('front page', () => {
  test('shows what an operator picked, in order, if visitors may see it', async () => {
    const ana = await world.person('ana')
    await world.core.operator.appoint('ana', true)
    const olga = (await world.signIn('ana')).actor
    await create(ana, 'one-wiki')
    await create(ana, 'two-wiki')
    await create(ana, 'secret', 'private')
    expect(await world.core.frontPage()).toEqual([])
    await expect(world.core.operator.setFrontPage(ana, ['one-wiki'])).rejects.toEqual(problem('not-allowed'))
    await world.core.operator.setFrontPage(olga, ['two-wiki', 'secret', 'one-wiki'])
    expect((await world.core.frontPage()).map((wiki) => wiki.address)).toEqual(['two-wiki', 'one-wiki'])
    expect(await world.core.operator.frontPage(olga)).toEqual(['two-wiki', 'secret', 'one-wiki'])
    await world.core.operator.setFrontPage(olga, ['one-wiki'])
    expect((await world.core.frontPage()).map((wiki) => wiki.address)).toEqual(['one-wiki'])
    await expect(world.core.operator.setFrontPage(olga, ['one-wiki', 'gone'])).rejects.toEqual(problem('invalid', { field: 'addresses' }))
    await expect(world.core.operator.setFrontPage(olga, Array.from({ length: 11 }, (_, i) => `wiki-${i}`))).rejects.toEqual(problem('invalid', { field: 'addresses' }))
  })

  test('appointing needs an existing account', async () => {
    await expect(world.core.operator.appoint('nobody', true)).rejects.toEqual(problem('no-account'))
  })
})

test('a page keeps the licenses its text was written under', async () => {
  const ana = await world.person('ana')
  const { id } = await create(ana)
  const pageId = (await world.core.pages.create(ana, id, at('tides'), content('Noon'))).id
  const licenses = async () => {
    const found = await world.core.pages.find(null, id, at('tides'))
    return found.kind === 'page' ? found.page.licenses : null
  }
  const settings = (await world.core.wikis.settings(ana, id))
  await world.core.wikis.updateSettings(ana, id, { ...settings, license: 'cc0-1.0' })
  expect(await licenses()).toEqual(['cc-by-sa-4.0'])
  await world.core.pages.save(ana, pageId, { ...content('Midnight'), base: 1 })
  expect(await licenses()).toEqual(['cc0-1.0', 'cc-by-sa-4.0'])
  await world.core.history.restore(ana, pageId, 1, { base: 2, summary: '' })
  expect(await licenses()).toEqual(['cc-by-sa-4.0', 'cc0-1.0'])
})
