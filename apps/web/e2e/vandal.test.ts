import type { Actor, WikiSettings } from '@wikistead/core'
import sharp from 'sharp'
import { type App, expect, type Page, test } from './app.ts'

const picture = (color: string) => sharp({ create: { width: 40, height: 30, channels: 3, background: color } }).png().toBuffer()
const path = (name: string) => ({ category: name.includes(':') ? name.split(':')[0]! : '', name: name.split(':').at(-1)! })
const written = (text: string, more: { title?: string; tags?: string[] } = {}) =>
  ({ title: 'Untitled', tags: [], theme: null, summary: '', ...more, document: { version: 1 as const, children: [{ type: 'paragraph', children: [{ type: 'text' as const, text }] }] } })
const numbers = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index)

/** A wiki with 34 pages and 8 images. One of each is deleted. */
async function prepare(app: App, owner: string, address: string): Promise<{ id: string; ana: Actor }> {
  const ana = await app.actor(owner)
  const { id } = await app.core.wikis.create(ana, { name: 'Harrow', address, preset: 'open' })
  for (const number of numbers(1, 34)) await app.core.pages.create(ana, id, path(`p${number}`), written(`Text of page ${number}.`, { title: `Page ${number}`, tags: ['sea', `t${number}`] }))
  await app.core.pages.delete(ana, await idOf(app, ana, id, 'p34'), '')
  for (const number of numbers(1, 8)) await app.core.files.upload(ana, id, { pageId: null, name: `i${number}.png`, description: `Image ${number}`, data: await picture('teal'), replace: false })
  await app.core.files.delete(ana, (await app.core.files.find(ana, id, 'i8.png')).id)
  return { id, ana }
}

async function idOf(app: App, actor: Actor, wikiId: string, name: string): Promise<string> {
  const found = await app.core.pages.find(actor, wikiId, path(name))
  if (found.kind !== 'page') throw new Error(`${name}: ${found.kind}`)
  return found.page.id
}

/** Everything a visitor can see at these addresses, with the bytes of every image. */
async function look(app: App, wikiId: string, names: string[]): Promise<Record<string, unknown>> {
  const seen: Record<string, unknown> = {}
  for (const name of names) {
    const found = await app.core.pages.find(null, wikiId, path(name))
    seen[name] = found.kind === 'page' ? { title: found.page.title, tags: found.page.tags, document: found.page.document } : found
  }
  const { files } = await app.core.files.list(null, wikiId, {})
  for (const { name, url, description } of files) {
    const { host, pathname } = new URL(url)
    const { body, status } = await app.send(`http://${host}${pathname}`)
    seen[name] = { description, status, body }
  }
  return seen
}

test('a revert brings back a whole wiki, and undoing it brings back the damage', async ({ app, person, page: visitor }) => {
  test.setTimeout(60_000)
  const { id, ana } = await prepare(app, 'wilma', 'wrecked')
  const { core } = app
  const settings = await core.wikis.settings(ana, id) as WikiSettings
  await core.wikis.updateSettings(ana, id, { ...settings, permissions: { ...settings.permissions, delete: 'trusted', rename: 'trusted' } })
  const wanda = await app.actor('wido')
  await core.members.join(wanda, id)
  await core.members.setRole(ana, id, wanda.accountId, 'trusted')
  await app.sql`update accounts set created_at = now() - interval '1 year' where id = ${wanda.accountId}`

  const names = [...numbers(1, 34).map((number) => `p${number}`), ...numbers(1, 6).map((number) => `new${number}`), ...numbers(1, 6).map((number) => `moved:m${number}`), 'home']
  const before = await look(app, id, names)
  expect(Object.values(before).filter((value) => (value as { title?: string }).title)).toHaveLength(34)

  const pageId = (name: string) => idOf(app, wanda, id, name)
  const fileId = async (name: string) => (await core.files.find(wanda, id, name)).id
  // 14 edits, one in the browser. Some change titles and tags as well.
  const vandal = await person('wido')
  await vandal.goto(`${app.wiki('wrecked')}/-/enter?to=${encodeURIComponent('/-/edit/p1')}`)
  await vandal.getByLabel('Title').fill('Rubbish')
  await expect(vandal.getByRole('button', { name: 'Code', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await vandal.getByRole('textbox', { name: 'Text', exact: true }).fill('Rubbish')
  await vandal.getByRole('button', { name: 'Save', exact: true }).click()
  await vandal.waitForURL(/\/p1$/)
  for (const number of numbers(2, 14)) await core.pages.save(wanda, await pageId(`p${number}`), { ...written('Rubbish', { title: number % 2 ? 'Rubbish' : `Page ${number}`, tags: ['rubbish'] }), base: 1 })
  // 6 new addresses. The first page loses its old one to a new page.
  for (const number of numbers(1, 6)) await core.pages.rename(wanda, await pageId(`p${14 + number}`), { to: path(`moved:m${number}`), keepRedirect: number > 1, summary: '' })
  await core.pages.create(wanda, id, path('p15'), written('Buy this'))
  for (const number of numbers(1, 6)) await core.pages.create(wanda, id, path(`new${number}`), written('Buy this'))
  // 9 deleted, 2 of them edited before, and one that was deleted comes back.
  for (const number of [2, 3, ...numbers(21, 27)]) await core.pages.delete(wanda, await pageId(`p${number}`), '')
  const gone = (await core.pages.deleted(ana, id)).find(({ name }) => name === 'p34')
  await core.pages.undelete(wanda, gone!.id)
  const add = async (name: string, replace: boolean) => core.files.upload(wanda, id, { pageId: null, name, description: 'Rubbish', data: await picture('red'), replace })
  for (const number of [1, 2, 3]) await add(`i${number}.png`, true)
  for (const name of ['i3.png', 'i4.png', 'i5.png']) await core.files.delete(wanda, await fileId(name))
  await add('i4.png', false)
  await add('advert.png', false)
  const damaged = await look(app, id, names)
  expect(Object.keys(before).filter((name) => JSON.stringify(before[name]) === JSON.stringify(damaged[name])).sort()).toEqual(['home', 'i6.png', 'i7.png', ...numbers(28, 33).map((number) => `p${number}`)])

  const page = await person('wilma')
  await page.goto(`${app.wiki('wrecked')}/-/enter?to=${encodeURIComponent('/-/revert/wido')}`)
  await page.getByRole('button', { name: /^Revert \d+ changes$/ }).click()
  await expect(page.getByRole('heading', { name: 'Changes by wido, reverted' })).toBeVisible()
  expect(await look(app, id, names)).toEqual(before)
  await visitor.goto(`${app.wiki('wrecked')}/p1`)
  await expect(visitor.getByRole('heading', { name: 'Page 1' })).toBeVisible()
  await expect.poll(async () => (await core.search.find(null, id, { text: 'rubbish', ip: '10.1.1.1' })).total).toBe(0)

  await page.getByRole('button', { name: 'Undo this revert' }).click()
  await expect(page.getByText('Everything is as it was before the revert.')).toBeVisible()
  expect(await look(app, id, names)).toEqual(damaged)
})

test('readers of a new wiki see nothing of what a stranger does to it', async ({ app, person, page: visitor }) => {
  const { id, ana } = await prepare(app, 'wim', 'untouched')
  // The other tests turn waiting off. This is how a new wiki starts.
  await app.sql`update wikis set approvals = 3 where id = ${id}`
  const { core } = app
  const names = [...numbers(1, 34).map((number) => `p${number}`), 'new1', 'new2', 'moved:m1', 'home']
  const before = await look(app, id, names)
  const changesBefore = await titles(visitor, app)
  const same = async () => {
    expect(await look(app, id, names)).toEqual(before)
    expect(await titles(visitor, app)).toEqual(changesBefore)
  }
  const stranger = await app.actor('waldo')
  await core.members.join(stranger, id)
  const pageId = (name: string) => idOf(app, ana, id, name)
  const fileId = async (name: string) => (await core.files.find(ana, id, name)).id
  const done: string[] = []
  const attempt = async (what: string, run: () => Promise<unknown>) => { await run().then(() => done.push(what), (error) => { if (!error.code || !['newcomer', 'not-allowed', 'no-page', 'no-file'].includes(error.code)) throw error }) }
  for (const number of numbers(1, 6)) await attempt('edit', async () => core.pages.save(stranger, await pageId(`p${number}`), { ...written('Rubbish'), base: 1 }))
  await same()
  for (const name of ['new1', 'new2']) await attempt('create', () => core.pages.create(stranger, id, path(name), written('Buy this')))
  await attempt('rename', async () => core.pages.rename(stranger, await pageId('p7'), { to: path('moved:m1'), keepRedirect: true, summary: '' }))
  await attempt('delete', async () => core.pages.delete(stranger, await pageId('p8'), ''))
  await same()
  await attempt('replace', async () => core.files.upload(stranger, id, { pageId: null, name: 'i1.png', description: '', data: await picture('red'), replace: true }))
  await attempt('upload', async () => core.files.upload(stranger, id, { pageId: null, name: 'advert.png', description: '', data: await picture('red'), replace: false }))
  await attempt('delete image', async () => core.files.delete(stranger, await fileId('i2.png')))
  await same()
  expect([...new Set(done)]).toEqual(expect.arrayContaining(['edit', 'create', 'upload']))
  expect(done).not.toContain('delete')
  expect(done).not.toContain('delete image')

  const page = await person('wim')
  await page.goto(`${app.wiki('untouched')}/-/enter?to=${encodeURIComponent('/-/revert/waldo')}`)
  await page.getByRole('button', { name: /^Revert|^Decline/ }).click()
  await expect(page.getByRole('heading', { name: 'Changes by waldo, reverted' })).toBeVisible()
  await same()
  expect((await core.waiting.list(ana, id, {})).changes).toEqual([])
})

/** What a visitor reads in the list of recent changes. */
async function titles(visitor: Page, app: App): Promise<string[]> {
  await visitor.goto(`${app.wiki('untouched')}/-/changes`)
  return visitor.getByRole('main').getByRole('listitem').allTextContents()
}
