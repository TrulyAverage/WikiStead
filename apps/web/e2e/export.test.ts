import { once } from 'node:events'
import { request as httpRequest, type IncomingHttpHeaders } from 'node:http'
import { checkScreen, expect, test, type App } from './app.ts'

/** Downloads something as it is, with the cookies of a browser. */
async function fetchBytes(app: App, url: string, headers: Record<string, string> = {}): Promise<{ status: number; headers: IncomingHttpHeaders; data: Buffer }> {
  const { host, port, pathname } = new URL(url)
  const request = httpRequest({ host: '127.0.0.1', port, path: pathname, headers: { host, ...headers } }).end()
  const [response] = await once(request, 'response')
  return { status: response.statusCode, headers: response.headers, data: Buffer.concat(await response.toArray()) }
}

for (const javaScript of [true, false]) {
  test(`an owner exports a wiki ${javaScript ? 'with' : 'without'} JavaScript`, async ({ app, person }) => {
    const [address, owner] = javaScript ? ['packed', 'hedda'] as const : ['packed-plain', 'hugo'] as const
    await app.core.wikis.create(await app.actor(owner), { name: 'Packed', address, preset: 'open' })
    await app.write(owner, address, 'tides', 'High water.')
    const page = await person(owner, { javaScript })
    await page.goto(`${app.wiki(address)}/-/enter?to=%2F-%2Fsettings`)
    await page.getByRole('link', { name: 'Export this wiki' }).click()
    await expect(page.getByRole('heading', { name: 'Export Packed' })).toBeVisible()
    if (javaScript) await checkScreen(page, 'export')
    await page.getByRole('button', { name: 'Export this wiki' }).click()
    await expect(page.getByText('You get a mail when it is ready.').or(page.getByRole('link', { name: 'Download the archive' }))).toBeVisible()

    const link = await app.link(`${owner}@example.org`)
    expect(link).toBe(`${app.url}/-/export/${address}`)
    if (!javaScript) await page.goto(link)
    const download = page.getByRole('link', { name: 'Download the archive' })
    await expect(download).toBeVisible({ timeout: 10_000 })
    if (javaScript) await checkScreen(page, 'export-ready')

    const url = new URL((await download.getAttribute('href'))!, app.url).href
    const cookie = (await page.context().cookies(app.url)).map(({ name, value }) => `${name}=${value}`).join('; ')
    const whole = await fetchBytes(app, url, { cookie })
    expect(whole.status).toBe(200)
    expect(whole.headers['content-disposition']).toMatch(new RegExp(`^attachment; filename="${address}-\\d{4}-\\d\\d-\\d\\d\\.zip"$`))
    expect(whole.headers['cache-control']).toBe('private, no-store')
    expect(Number(whole.headers['content-length'])).toBe(whole.data.length)
    const start = await fetchBytes(app, url, { cookie, range: 'bytes=0-499' })
    const rest = await fetchBytes(app, url, { cookie, range: 'bytes=500-', 'if-range': String(start.headers.etag) })
    expect([start.status, rest.status]).toEqual([206, 206])
    expect(rest.headers['content-range']).toBe(`bytes 500-${whole.data.length - 1}/${whole.data.length}`)
    expect(Buffer.concat([start.data, rest.data]).equals(whole.data)).toBe(true)
    expect((await fetchBytes(app, url, { cookie, range: `bytes=${whole.data.length}-` })).status).toBe(416)
    expect((await fetchBytes(app, url, { cookie, range: 'bytes=5-9', 'if-range': '"other"' })).status).toBe(200)
    expect((await fetchBytes(app, url)).status).toBe(401)
  })
}

test('only owners find the screen, and an operator can refuse exports', async ({ app, person }) => {
  const { id } = await app.core.wikis.create(await app.actor('hilda'), { name: 'Shut', address: 'shut-in', preset: 'open' })
  const other = await person('horst')
  expect((await other.goto(`${app.url}/-/export/shut-in`))?.status()).toBe(404)
  await app.core.transfers.export(await app.actor('hilda'), id)
  const owner = await person('hilda')
  await owner.goto(`${app.url}/-/export/shut-in`)
  await expect(owner.getByRole('link', { name: 'Download the archive' })).toBeVisible({ timeout: 25_000 })
  const url = new URL((await owner.getByRole('link', { name: 'Download the archive' }).getAttribute('href'))!, app.url).href
  expect((await other.goto(url))?.status()).toBe(404)

  await app.actor('hella')
  await app.operator('hella')
  const page = await person('hella')
  await page.goto(`${app.url}/-/operator/wikis?address=shut-in`)
  await page.getByLabel('Reason for refusing exports').fill('Private letters')
  await page.getByRole('button', { name: 'Refuse exports' }).click()
  await expect(page.getByText('The owners may not export this wiki. Reason: Private letters')).toBeVisible()
  await checkScreen(page, 'operator-export-refused')
  expect((await owner.goto(url))?.status()).toBe(404)
  await owner.goto(`${app.url}/-/export/shut-in`)
  await expect(owner.getByText('do not allow exports of this wiki. Reason: Private letters')).toBeVisible()
  await expect(owner.getByRole('button', { name: 'Export this wiki' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Allow exports' }).click()
  await expect(page.getByLabel('Reason for refusing exports')).toBeVisible()
  await page.goto(`${app.url}/-/operator/log`)
  await expect(page.getByText('refused exports of the wiki Shut at shut-in: Private letters')).toBeVisible()
})
