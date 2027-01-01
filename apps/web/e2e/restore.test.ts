import { buffer } from 'node:stream/consumers'
import sharp from 'sharp'
import { type App, checkScreen, ensureAccount, expect, type Page, signIn, startApp, test } from './app.ts'

/** A wiki with a page for everyone, one for moderators and an image, as an archive. */
async function makeArchive(app: App, owner: string, helper: string, address: string): Promise<Buffer> {
  const ines = await app.actor(owner)
  const { id } = await app.core.wikis.create(ines, { name: 'Old Harbour', address, preset: 'open' })
  const ivo = await app.actor(helper)
  await app.sql`insert into members (wiki_id, account_id, role) values (${id}, ${ivo.accountId}, 'moderator')`
  const data = await sharp({ create: { width: 60, height: 40, channels: 3, background: 'teal' } }).png().toBuffer()
  await app.core.files.upload(ines, id, { pageId: null, name: 'pier.png', description: 'The pier', data, replace: false })
  await app.write(helper, address, 'tides', 'High water at **noon**.\n\n![The pier](pier.png)')
  await app.write(helper, address, 'tides', 'High water at **midnight**.\n\n![The pier](pier.png)')
  const secret = await app.write(owner, address, 'secret', 'The code is 1234.')
  await app.core.pages.setAccess(ines, secret, {}, { view: 'moderator' })
  await app.write(owner, address, 'home', 'Welcome to the harbour.')
  await app.core.transfers.export(ines, id)
  let transfer: string | undefined
  await expect.poll(async () => { transfer = (await app.core.transfers.list(ines, id)).transfers.find(({ available }) => available)?.id; return transfer }, { timeout: 20_000 }).toBeTruthy()
  return buffer((await app.core.transfers.open(ines, transfer!)).stream)
}

test.describe.configure({ mode: 'parallel' })

const zip = (buffer: Buffer) => ({ name: 'harbour.zip', mimeType: 'application/zip', buffer })
async function send(page: Page, { name = '', address, archive }: { name?: string; address?: string; archive: Buffer }): Promise<void> {
  await page.getByLabel('Name', { exact: true }).fill(name)
  if (address !== undefined) await page.getByLabel('Address', { exact: true }).fill(address)
  await page.getByLabel('Archive').setInputFiles(zip(archive))
  await page.getByRole('button', { name: 'Restore wiki' }).click()
}

for (const javaScript of [false, true]) {
  test(`a wiki comes back from its archive ${javaScript ? 'with' : 'without'} JavaScript`, async ({ app, person, browser }) => {
    const [owner, helper, other, before, after] = javaScript ? ['iris', 'igor', 'ilse', 'harbour-js', 'harbour-js-new'] as const : ['ines', 'ivo', 'ida', 'harbour', 'harbour-new'] as const
    const archive = await makeArchive(app, owner, helper, before)
    const page = await person(other, { javaScript })
    await page.goto(`${app.url}/-/account`)
    await page.getByRole('link', { name: 'Restore a wiki' }).click()
    await expect(page.getByRole('heading', { name: 'Restore a wiki' })).toBeVisible()
    if (javaScript) await checkScreen(page, 'restore')

    // An address that is taken is a problem, and what was typed stays.
    await send(page, { name: 'New Harbour', address: before, archive })
    await expect(page.getByText('This address is taken.')).toBeVisible()
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('New Harbour')
    await send(page, { name: 'New Harbour', address: after, archive })
    await expect(page.getByRole('heading', { name: 'Restoring New Harbour' })).toBeVisible()
    const link = await app.link(`${other}@example.org`)
    expect(link).toBe(`${app.wiki(after)}/`)
    if (!javaScript) await page.reload()
    await expect(page.getByText('New Harbour is restored.')).toBeVisible({ timeout: 10_000 })
    if (javaScript) await checkScreen(page, 'restored')
    await page.getByRole('link', { name: 'Open the wiki' }).click()
    await page.waitForURL(`${app.wiki(after)}/`)

    // A visitor sees the same on both.
    const visitor = await (await browser.newContext()).newPage()
    const look = async (address: string) => {
      const seen: unknown[] = []
      for (const path of ['/', '/tides', '/secret', '/-/history/tides/1']) {
        const response = await visitor.goto(app.wiki(address) + path)
        seen.push(response!.status(), await visitor.getByRole('article').first().innerText({ timeout: 500 }).catch(() => ''))
      }
      await visitor.goto(`${app.wiki(address)}/tides`)
      const image = visitor.getByRole('img', { name: 'The pier' })
      seen.push(await image.evaluate((image: HTMLImageElement) => [image.naturalWidth, image.naturalHeight]))
      return seen
    }
    const seen = await look(before)
    expect(seen.slice(0, 3)).toEqual([200, expect.stringContaining('Welcome'), 200])
    expect(seen.at(-1)).toEqual([60, 40])
    expect(await look(after)).toEqual(seen)
    await visitor.context().close()

    // The owner sees who had a role.
    await page.goto(`${app.wiki(after)}/-/members`)
    const former = page.getByRole('region', { name: 'People from before' })
    await expect(former).toContainText(`${owner}, Owner`)
    await expect(former).toContainText(`${helper}, Moderator`)
    if (javaScript) await checkScreen(page, 'members after a restore')
    await former.getByRole('button', { name: 'Do not show this again' }).click()
    await expect(former).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Members' })).toBeVisible()

    // And can take a name away.
    await page.goto(`${app.wiki(after)}/-/history/tides`)
    await page.getByRole('main').getByRole('link', { name: helper }).first().click()
    await expect(page.getByText('came here with the archive')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Block' })).toHaveCount(0)
    if (javaScript) await checkScreen(page, 'imported person')
    await page.getByRole('link', { name: 'Remove this name' }).click()
    if (javaScript) await checkScreen(page, 'forget')
    await page.getByRole('button', { name: 'Remove the name' }).click()
    await expect(page.getByRole('heading', { name: 'Former author' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Remove this name' })).toHaveCount(0)
    await page.goto(`${app.wiki(after)}/-/log`)
    await expect(page.getByText('removed the name of an author, who is now shown as Former author')).toBeVisible()
    await expect(page.getByText(`restored this wiki from an archive of ${app.wiki(before)}/`)).toBeVisible()
    if (javaScript) await checkScreen(page, 'log after a restore')
  })
}

test('a broken archive says what is wrong and leaves the address free', async ({ app, person }) => {
  const archive = await makeArchive(app, 'imke', 'ilan', 'broken-from')
  const page = await person('irma')
  await page.goto(`${app.url}/-/restore`)
  await page.getByLabel('Address', { exact: true }).fill('broken-to')
  await page.getByRole('button', { name: 'Restore wiki' }).click()
  await expect(page).toHaveURL(`${app.url}/-/restore`)
  await send(page, { address: 'broken-to', archive: archive.subarray(0, archive.length - 200) })
  await expect(page.getByRole('heading', { name: 'This wiki could not be restored' })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('list', { name: 'Problems' }).getByRole('listitem').first()).toBeVisible()
  await checkScreen(page, 'restore-failed')
  expect(await app.link('irma@example.org')).toBe(page.url())
  await page.getByRole('link', { name: 'Try again' }).click()
  await expect(page.getByLabel('Address', { exact: true })).toHaveValue('broken-to')
  await send(page, { address: 'broken-to', archive })
  await expect(page.getByText('Old Harbour is restored.')).toBeVisible({ timeout: 15_000 })

  const other = await person('ilan')
  expect((await other.goto(page.url()))?.status()).toBe(404)
})

test('only forms that carry files can be large', async ({ app }) => {
  const post = (path: string, length: number, origin = app.url) => app.send(app.url + path, { method: 'POST', headers: { origin, accept: 'text/html', 'content-type': 'multipart/form-data; boundary=b', 'content-length': String(length) }, body: 'x'.repeat(length) })
  expect((await post('/-/create', 65_000)).status).toBe(413)
  expect((await post('/-/account', 65_000)).status).toBe(413)
  expect((await post('/-/restore/0', 65_000)).status).toBe(413)
  // Someone who is not signed in is sent to do that.
  expect(await post('/-/restore', 12_000_000)).toMatchObject({ status: 303, headers: { location: '/-/sign-in?next=%2F-%2Frestore' } })
})

test('an installation with a single wiki starts from an archive', async ({ app, browser }) => {
  const archive = await makeArchive(app, 'iwan', 'ilka', 'single-from')
  const single = await startApp({ SINGLE_WIKI: 'true' })
  try {
    await ensureAccount(single, 'olga')
    const page = await (await browser.newContext()).newPage()
    await signIn(page, single, 'olga')
    await page.goto(single.url)
    await expect(page.getByText('This wiki is not set up yet')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Restore it from an archive' })).toHaveCount(0)
    await single.operator('olga')
    await page.reload()
    await page.getByRole('link', { name: 'Restore it from an archive' }).click()
    await expect(page.getByLabel('Address', { exact: true })).toHaveCount(0)
    await send(page, { archive })
    await expect(page.getByText('Old Harbour is restored.')).toBeVisible({ timeout: 15_000 })
    await page.getByRole('link', { name: 'Open the wiki' }).click()
    await expect(page.getByText('Welcome to the harbour.')).toBeVisible()
    await page.goto(`${single.url}/-/account`)
    await expect(page.getByRole('link', { name: 'Restore a wiki' })).toHaveCount(0)
    await page.context().close()
  } finally {
    await single.close()
  }
})
