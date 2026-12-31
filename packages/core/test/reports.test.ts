import { schema } from '@wikistead/db'
import { eq } from 'drizzle-orm'
import sharp from 'sharp'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { type Actor, type Core, PRESETS } from '../src/index.ts'
import { at, cast, content, createWorld, override, problem, tally, type World } from './setup.ts'

let world: World
let core: Core
let ana: Actor
let wikiId: string
let page: string
const ip = '10.7.0.1'
beforeEach(async () => {
  world = await createWorld()
  core = world.core
  ana = await world.person('ana')
  wikiId = (await core.wikis.create(ana, { name: 'Skerry', address: 'skerry', preset: 'open' })).id
  page = (await core.pages.create(ana, wikiId, at('tides'), content('x'))).id
})
afterEach(() => world.close())

const open = async (actor: Actor | null = ana) => (await core.reports.list(actor, wikiId, {})).groups

test('reports about the same thing are shown and settled together', async () => {
  const [gus, ida] = [await world.person('gus'), await world.person('ida')]
  const { id: file } = await core.files.upload(ana, wikiId, { pageId: null, name: 'a.png', description: '', replace: false, data: await sharp({ create: { width: 8, height: 8, channels: 3, background: 'teal' } }).png().toBuffer() })
  await core.reports.send(gus, wikiId, { about: { page }, text: ' It says rubbish. ', ip })
  world.pass({ minutes: 1 })
  await core.reports.send(null, wikiId, { about: { file }, text: 'Not theirs', ip })
  world.pass({ minutes: 1 })
  await core.reports.send(gus, wikiId, { about: { person: 'ana' }, text: 'Rude', ip })
  world.pass({ minutes: 1 })
  await core.reports.send(ida, wikiId, { about: { page }, text: 'Same here', ip })
  const groups = await open()
  expect(groups.map(({ about }) => about)).toEqual([
    { kind: 'page', id: page, name: 'Tides', address: 'tides', deleted: false }, { kind: 'person', id: ana.accountId, name: 'ana', address: 'ana', deleted: false },
    { kind: 'file', id: file, name: 'a.png', address: 'a.png', deleted: false },
  ])
  expect(groups[0]).toMatchObject({ total: 2, settled: null, reports: [{ text: 'It says rubbish.', by: { name: 'gus' } }, { text: 'Same here', by: { name: 'ida' } }] })
  expect(groups[2]!.reports[0]!.by).toBeNull()
  expect(await core.moderation.counts(ana, wikiId)).toEqual({ waiting: 0, reports: 3 })

  // Whatever arrives while a moderator reads stays open.
  await core.reports.send(null, wikiId, { about: { page }, text: 'New', ip })
  const settle = () => core.reports.settle(ana, wikiId, groups[0]!.reports.map(({ id }) => id), 'Looked at it')
  expect(await tally(5, settle)).toEqual({ ok: 1, 'already-settled': 4 })
  expect((await open())[0]).toMatchObject({ about: { name: 'Tides' }, total: 1, reports: [{ text: 'New' }] })
  expect((await core.reports.list(ana, wikiId, { settled: true })).groups).toEqual([
    expect.objectContaining({ total: 2, settled: { by: 'ana', at: expect.any(Date), note: 'Looked at it' } }),
  ])
})

test('someone can report only what they can see', async () => {
  const gus = await world.person('gus')
  const send = (actor: Actor | null, about: Parameters<Core['reports']['send']>[2]['about']) => core.reports.send(actor, wikiId, { about, text: 'x', ip })
  await override(world, wikiId, { page }, { view: 'admin' })
  await expect(send(gus, { page })).rejects.toEqual(problem('no-page'))
  await expect(send(gus, { page: '00000000-0000-4000-8000-000000000000' })).rejects.toEqual(problem('no-page'))
  await expect(send(gus, { file: '00000000-0000-4000-8000-000000000000' })).rejects.toEqual(problem('no-file'))
  await expect(send(gus, { person: 'nobody' })).rejects.toEqual(problem('no-person'))
  const other = await core.wikis.create(gus, { name: 'Other', address: 'other', preset: 'open' })
  const { id: foreign } = await core.pages.create(gus, other.id, at('x'), content('x'))
  await expect(send(gus, { page: foreign })).rejects.toEqual(problem('no-page'))
  await world.db.update(schema.wikis).set({ permissions: { ...PRESETS.open.permissions, view: 'member' } }).where(eq(schema.wikis.id, wikiId))
  // A single page can be open although the wiki is not.
  await override(world, wikiId, { page }, { view: 'visitor' })
  await send(gus, { page })
  await expect(send(gus, { person: 'ana' })).rejects.toEqual(problem('private'))
  for (const actor of [null, gus]) await expect(send(actor, 'wiki')).rejects.toEqual(problem('private'))
})

test('a page that is hidden after the report is reported only to those who may open it', async () => {
  const people = await cast(world, wikiId)
  await core.reports.send(null, wikiId, { about: { page }, text: 'x', ip })
  const { reports } = (await open())[0]!
  await override(world, wikiId, { page }, { view: 'admin' })
  expect(await open(people.moderator)).toEqual([])
  expect(await core.moderation.counts(people.moderator, wikiId)).toEqual({ waiting: 0, reports: 0 })
  await expect(core.reports.settle(people.moderator, wikiId, reports.map(({ id }) => id), '')).rejects.toEqual(problem('already-settled'))
  expect(await open(people.admin)).toHaveLength(1)
  for (const role of ['visitor', 'user', 'member', 'trusted'] as const) await expect(open(people[role])).rejects.toMatchObject({ name: 'Problem' })
  await override(world, wikiId, { page }, {})
  await core.pages.delete(ana, page, '')
  expect((await open())[0]!.about).toMatchObject({ deleted: true, id: page })
})

test('a report about the wiki reaches only operators', async () => {
  const gus = await world.person('gus')
  await core.blocks.block(ana, wikiId, gus.accountId, { reason: 'x', until: null })
  await expect(core.reports.send(gus, wikiId, { about: { page }, text: 'x', ip })).rejects.toEqual(problem('blocked'))
  await core.reports.send(gus, wikiId, { about: 'wiki', text: 'They block everyone', ip })
  expect(await open()).toEqual([])
  expect((await core.moderation.counts(ana, wikiId))!.reports).toBe(0)
  await expect(core.operator.reports(ana, {})).rejects.toEqual(problem('not-allowed'))
  const operator = { ...await world.person('olga'), operator: true }
  const { groups } = await core.operator.reports(operator, {})
  expect(groups).toEqual([expect.objectContaining({ about: { kind: 'wiki', id: wikiId, name: 'Skerry', address: 'skerry', deleted: false }, reports: [expect.objectContaining({ text: 'They block everyone' })] })])
  const ids = groups[0]!.reports.map(({ id }) => id)
  await expect(core.reports.settle(ana, wikiId, ids, '')).rejects.toEqual(problem('already-settled'))
  await core.operator.settleReports(operator, ids, '')
  expect((await core.operator.reports(operator, {})).groups).toEqual([])
})

test('reports are limited', async () => {
  const gus = await world.person('gus')
  const send = (actor: Actor | null, ip: string, about: 'wiki' | { page: string } = { page }) => core.reports.send(actor, wikiId, { about, text: 'x', ip })
  for (const text of ['', ' ', 'x'.repeat(1001)]) await expect(core.reports.send(gus, wikiId, { about: { page }, text, ip })).rejects.toEqual(problem('invalid', { field: 'text' }))
  expect(await tally(12, () => send(gus, ip))).toEqual({ ok: 10, 'too-many-attempts': 2 })
  expect(await tally(7, () => send(null, ip))).toEqual({ ok: 5, 'too-many-attempts': 2 })
  // Someone who has not confirmed their address counts like a visitor.
  const lea = await world.person('lea', { confirmed: false })
  await expect(send(lea, ip)).rejects.toEqual(problem('too-many-attempts'))
  await send(lea, '10.8.0.1')
  expect(await tally(50, (index) => send(null, `10.9.${index}.1`))).toEqual({ ok: 44, 'too-many-attempts': 6 })
  // A flood of these does not keep anyone from reaching the operators.
  await send(null, '10.10.0.1', 'wiki')
  world.pass({ days: 1, seconds: 1 })
  await send(null, ip)
  expect(JSON.stringify(await world.db.select().from(schema.reports))).not.toContain('10.')
})

test('long lists come in parts', async () => {
  await world.db.insert(schema.accounts).values(Array.from({ length: 60 }, (_, index) => ({ username: `p${index}`, email: `p${index}@example.org`, passwordHash: 'x' })))
  const people = await world.db.select().from(schema.accounts)
  await world.db.insert(schema.reports).values(people.map(({ id }, index) => ({ wikiId, toOperator: false, personId: id, text: `${index}`, createdAt: new Date(1_000_000_000_000 + Math.floor(index / 3) * 1000) })))
  for (const settled of [false, true]) {
    if (settled) await world.db.update(schema.reports).set({ settledAt: new Date(), settledBy: ana.accountId, note: '' })
    const seen: string[] = []
    let next: string | null | undefined
    do {
      const part = await core.reports.list(ana, wikiId, { settled, before: next ?? undefined })
      seen.push(...part.groups.map(({ about }) => about.id))
      next = part.next
    } while (next)
    expect(new Set(seen).size).toBe(people.length)
    expect(seen).toHaveLength(people.length)
  }
})
